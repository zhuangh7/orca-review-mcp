const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const {
  StdioServerTransport,
} = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { project } = require("./git.cjs");
const roots = process.argv.slice(2);
const server = new McpServer({ name: "orca_review", version: "0.1.0" });
const result = (value) => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
});
async function list() {
  return Promise.all(roots.map(project));
}
server.registerTool(
  "review_list",
  {
    description: "List local Git worktrees configured for Orca Review.",
    annotations: { readOnlyHint: true },
  },
  async () => result(await list()),
);
server.registerTool(
  "review_show",
  {
    description:
      "Open the local macOS Orca Review window for a registered repository. Does not start AI analysis.",
    inputSchema: {
      worktree: z.string().optional(),
      revision: z.enum(["work", "latest"]).default("work"),
    },
  },
  async ({ worktree, revision }) => {
    const trees = await list();
    const root = worktree ?? trees[0]?.id;
    if (!trees.some((t) => t.id === root))
      throw Error("Use review_list to select a registered worktree");
    const dirs = [root, ...trees.map((t) => t.id).filter((d) => d !== root)];
    const executable = require("electron");
    await new Promise((resolve, reject) => {
      const child = spawn(
        executable,
        [path.resolve(__dirname, "app.cjs"), revision, ...dirs],
        {
          cwd: __dirname,
          detached: true,
          stdio: ["ignore", "ignore", "ignore", "ipc"],
        },
      );
      child.unref();
      const timer = setTimeout(() => {
        child.disconnect();
        reject(Error("启动超时，请检查窗口"));
      }, 20000);
      child.once("message", () => {
        clearTimeout(timer);
        resolve();
      });
      child.once("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(Error("启动失败 " + code));
      });
    });
    return result({ worktree: root, revision, opened: true });
  },
);
server.connect(new StdioServerTransport()).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
