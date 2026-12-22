const { spawn } = require("node:child_process"),
  path = require("node:path");
module.exports = function voice(win, bg, profile) {
  let proc,
    seq = 0;
  function stop() {
    const p = proc;
    proc = null;
    if (p) p.kill();
  }
  win.on("blur", stop);
  win.on("closed", stop);
  function run(action, text = "") {
    if (action === "fixture") return bg;
    let pcm;
    if (action === "pcm") {
      if (!(text instanceof Uint8Array) || text.length > 2100000) throw Error("语音长度异常");
      if (!bg) pcm = Buffer.from(text).toString("base64");
      text = "";
      action = "listen";
    }
    stop();
    if (action === "stop") return;
    if (!["speak", "listen"].includes(action)) throw Error("语音操作不可用");
    if (!bg && (!win.isFocused() || win.isMinimized())) throw Error("请先切回 Review 窗口");
    if (typeof text !== "string" || text.length > 3500) throw Error("朗读内容过长");
    const wav = bg
      ? path.join(profile, action === "listen" ? "voice-input-" + ++seq + ".wav" : "voice-test.wav")
      : undefined;
    if (bg && action === "listen" && !require("fs").existsSync(wav)) return { stopped: true };
    return new Promise((resolve, reject) => {
      const p = (proc = spawn(
        path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"),
        ["-NoLogo", "-NonInteractive", "-NoProfile", "-File", path.join(__dirname, "voice.ps1")],
        { windowsHide: true, stdio: "pipe" },
      ));
      let out = "",
        expired = false;
      const timer = setTimeout(
        () => {
          expired = true;
          p.kill();
        },
        action === "listen" ? 45000 : 360000,
      );
      p.stderr.resume();
      p.stdout.setEncoding("utf8");
      p.stdout.on("data", (b) => (out += b));
      p.stdin.on("error", () => {});
      p.stdin.end(JSON.stringify({ action, text, wav, pcm }));
      p.on("error", () => {
        clearTimeout(timer);
        reject(Error("Windows 语音服务未启动"));
      });
      p.on("close", (code) => {
        clearTimeout(timer);
        if (proc !== p) return resolve({ stopped: true });
        proc = null;
        if (expired) return reject(Error("语音超时，请重试"));
        if (code !== 0)
          return reject(
            Error(
              action === "listen"
                ? "无法识别，请检查 Windows 麦克风权限及中文语音包"
                : "无法朗读，请检查中文语音包",
            ),
          );
        try {
          resolve(out.trim() ? JSON.parse(out) : {});
        } catch {
          reject(Error("语音结果无法解析"));
        }
      });
    });
  }
  return run;
};
