const cp = require("child_process"),
  readline = require("readline");
module.exports = function repository(root) {
  let child,
    queue = [],
    timer;
  function stop() {
    clearTimeout(timer);
    child?.kill();
    child = null;
    for (const q of queue.splice(0)) q.reject(Error("仓库连接中断，请重试"));
  }
  function start() {
    // Windows OpenSSH exits 255 without ProgramData in filtered MCP environments.
    const env = { ...process.env };
    if (!env.ProgramData)
      env.ProgramData = require("path").join(process.env.SystemDrive || "C:", "/ProgramData");
    const proc = (child = cp.spawn(
      require("path").join(
        process.env.SystemRoot || "C:/Windows",
        "System32",
        "OpenSSH",
        "ssh.exe",
      ),
      [
        "-C",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=10",
        ...require("./settings.cjs").remote("navigate"),
      ],
      { env, windowsHide: true, stdio: "pipe" },
    ));
    proc.on("error", () => {
      if (proc === child) stop();
    });
    proc.on("close", () => {
      if (proc === child) stop();
    });
    proc.stdin.on("error", () => {});
    proc.stderr.resume();
    readline.createInterface({ input: proc.stdout }).on("line", (line) => {
      if (proc !== child) return;
      let x;
      try {
        x = JSON.parse(line);
      } catch {
        return;
      }
      if (!("ok" in x || "error" in x)) return;
      const q = queue.shift();
      if (x.ok) q?.resolve(x.value);
      else q?.reject(Error(x.error));
      clearTimeout(timer);
      if (queue.length) timer = setTimeout(stop, 65000);
    });
  }
  return {
    stop,
    request(a) {
      return new Promise((resolve, reject) => {
        if (!child) start();
        if (!queue.length) timer = setTimeout(stop, 65000);
        queue.push({ resolve, reject });
        child.stdin.write(JSON.stringify({ ...a, root }) + "\n");
      });
    },
  };
};
