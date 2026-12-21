const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { snapshot, history } = require("./git.cjs");
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const {
  StdioClientTransport,
} = require("@modelcontextprotocol/sdk/client/stdio.js");
function fixture(t) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(require("node:os").tmpdir(), "orca-test-")),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      "/usr/bin/git",
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.org",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: root },
    );
  git("init", "-q");
  const write = (file, text) => fs.writeFileSync(path.join(root, file), text);
  return { root, write, git };
}
test("working tree, index, history and untracked files", async (t) => {
  const { root, write, git } = fixture(t);
  write("a b", "one\n");
  git("add", ".");
  assert.equal((await snapshot(root, "work")).data.files[0].added, 1);
  git("commit", "-qm", "initial");
  assert.deepEqual(await (await snapshot(root, "latest")).read(0), {
    before: "",
    after: "one\n",
  });
  write("a b", "two\n");
  git("add", ".");
  write("a b", "three\n");
  write("新文件", "hello");
  write("binary", Buffer.from([0, 1]));
  fs.symlinkSync("/etc/hosts", path.join(root, "link"));
  const s = await snapshot(root, "work");
  const read = (name) => s.read(s.data.files.findIndex((x) => x.path === name));
  assert.deepEqual(await read("a b"), { before: "one\n", after: "three\n" });
  assert.equal((await read("新文件")).after, "hello");
  assert.ok((await read("binary")).skip);
  assert.ok((await read("link")).skip);
  git("commit", "-qm", "second");
  assert.equal((await history(root)).items.length, 2);
  assert.equal((await (await snapshot(root, "latest")).read(0)).after, "two\n");
  fs.unlinkSync(path.join(root, "a b"));
  assert.deepEqual(await (await snapshot(root, "work")).read(0), {
    before: "two\n",
    after: "",
  });
  await assert.rejects(snapshot(root, "--help"));
});
test("MCP handshake, list and repository boundary", async (t) => {
  const { root } = fixture(t);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(__dirname, "server.cjs"), root],
    }),
  );
  t.after(() => client.close());
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
    "review_list",
    "review_show",
  ]);
  const listed = await client.callTool({ name: "review_list", arguments: {} });
  assert.equal(JSON.parse(listed.content[0].text)[0].id, root);
  assert.ok(
    (
      await client.callTool({
        name: "review_show",
        arguments: { worktree: "/" },
      })
    ).isError,
  );
});
