const cp = require("node:child_process"),
  path = require("node:path"),
  readline = require("node:readline");
module.exports = function start(cwd, worktree, trace = () => {}) {
  const child = cp.spawn(
    path.join(process.env.LOCALAPPDATA, "agy/bin/agy.exe"),
    ["acp", "--stdio", "--disable-telemetry", "--include-default-customizations=false"],
    { cwd, windowsHide: true, stdio: "pipe" },
  );
  const pending = new Map(),
    node = require("./node.json");
  let n = 0,
    answer = "",
    session;
  const send = (v) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...v }) + "\n");
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = ++n;
      pending.set(id, { resolve, reject });
      send({ id, method, params });
    });
  function stop() {
    child.kill();
    for (const p of pending.values()) p.reject(Error("agy 已断开"));
    pending.clear();
  }
  child.stdin.on("error", () => {});
  child.stderr.resume();
  child.on("error", stop);
  child.on("exit", stop);
  readline.createInterface({ input: child.stdout }).on("line", (l) => {
    let v;
    try {
      v = JSON.parse(l);
    } catch {
      return;
    }
    if (v.method === "session/update") {
      const u = v.params.update;
      if (session && session !== v.params.sessionId) return;
      if (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text")
        answer += u.content.text;
      if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update")
        trace(u.sessionUpdate, u.title, u.status, u.rawInput, u.rawOutput);
      return;
    }
    if (v.method === "session/request_permission") {
      const t = v.params.toolCall;
      const allow =
        /\breview_(search|read|show|reply|next)\b/.test(t.title || "") &&
        /^MCP Tool review_(search|read|show|next|reply)$/.test(t.title || "") &&
        (!worktree || ["MCP Tool review_search", "MCP Tool review_read"].includes(t.title));
      trace("permission", t.title, allow);
      const o = v.params.options.find((x) => x.kind === (allow ? "allow_once" : "reject_once"));
      send({
        id: v.id,
        result: {
          outcome: o ? { outcome: "selected", optionId: o.optionId } : { outcome: "cancelled" },
        },
      });
      return;
    }
    if (v.method) {
      if (v.id != null) send({ id: v.id, error: { code: -32601, message: "Not available" } });
      return;
    }
    const p = pending.get(v.id);
    if (!p) return;
    pending.delete(v.id);
    if (v.error) p.reject(Error(v.error.message));
    else p.resolve(v.result);
  });
  const init = async () => {
    await request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "orca-review", version: "2" },
    });
    const r = await request("session/new", {
      cwd,
      mcpServers: [
        {
          name: "orca_review",
          command: node,
          args: [
            path.join(__dirname, "tools.cjs"),
            ...(worktree ? ["--scope", worktree] : ["--check"]),
          ],
          env: [],
        },
      ],
    });
    session = r.sessionId;
    trace("session", session.slice(0, 7));
    return session;
  };
  return {
    stop,
    async ask(text) {
      if (!session) await init();
      answer = "";
      const v = await request("session/prompt", {
        sessionId: session,
        prompt: [{ type: "text", text }],
      });
      if (v.stopReason !== "end_turn" || !answer) throw Error("agy 未完成回答");
      return answer;
    },
  };
};
