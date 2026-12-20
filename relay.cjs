const fs = require("fs"),
  path = require("path"),
  cp = require("child_process"),
  net = require("net"),
  readline = require("readline");
const root = path.dirname(__dirname),
  state = path.join(root, "Relay");
fs.mkdirSync(state, { recursive: true });
let tunnel,
  connected = false,
  starts = 0;
const lock = net.createServer((s) => s.destroy());
lock.on("error", () => process.exit(0));
lock.listen("\\\\.\\pipe\\orca-review-remote-" + require("os").userInfo().username, run);
const info = (extra = {}) =>
  fs.writeFileSync(
    path.join(state, "status.json"),
    JSON.stringify({ pid: process.pid, connected, starts, updated: Date.now(), ...extra }),
  );
function run() {
  starts++;
  const peers = new Map();
  connected = false;
  info();
  const s = (tunnel = cp.spawn(
    path.join(process.env.SystemRoot, "System32/OpenSSH/ssh.exe"),
    [
      "-T",
      "-o",
      "BatchMode=yes",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      "ServerAliveInterval=12",
      "-o",
      "ServerAliveCountMax=3",
      "-o",
      "ConnectTimeout=10",
      ...require("./settings.cjs").remote("listen"),
    ],
    { windowsHide: true, stdio: "pipe" },
  ));
  const send = (id, event, data = "") => {
    if (s.stdin.writable) s.stdin.write(JSON.stringify([id, event, data]) + "\n");
  };
  s.stdin.on("error", () => {});
  s.stderr.resume();
  s.on("error", () => {});
  readline.createInterface({ input: s.stdout }).on("line", (line) => {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!Array.isArray(msg)) return;
    const [id, op, data] = msg;
    if (op === "ready") {
      connected = true;
      info();
      return;
    }
    if (!/^[a-f0-9]{20}$/.test(id)) return;
    if (
      op === "open" &&
      typeof data === "string" &&
      data.length <= 4096 &&
      !peers.has(id) &&
      peers.size < 48
    ) {
      const env = { ...process.env, ORCA_REVIEW_CWD: data };
      delete env.ORCA_BACKGROUND_LAUNCH;
      delete env.ORCA_REVIEW_TEST_RID;
      const p = cp.spawn(process.execPath, [path.join(__dirname, "tools.cjs")], {
        stdio: "pipe",
        cwd: __dirname,
        windowsHide: true,
        env,
      });
      peers.set(id, p);
      p.stdout.on("data", (b) => send(id, "data", b.toString("base64")));
      p.stderr.resume();
      p.stdin.on("error", () => {});
      p.on("error", () => {});
      p.on("close", () => {
        peers.delete(id);
        send(id, "end");
      });
    } else if (op === "data" && typeof data === "string")
      peers.get(id)?.stdin.write(Buffer.from(data, "base64"));
    else if (op === "end") peers.get(id)?.stdin.end();
  });
  s.on("close", (code) => {
    connected = false;
    info({ code });
    for (const p of peers.values()) p.stdin.end();
    setTimeout(run, 7000);
  });
}
process.on("SIGTERM", () => {
  tunnel?.kill();
  process.exit();
});
