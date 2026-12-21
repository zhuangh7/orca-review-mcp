const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const fs = require("node:fs/promises");
const path = require("node:path");
const limit = 3000000;
async function git(root, ...args) {
  return (
    await promisify(execFile)(
      "/usr/bin/git",
      ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
      { cwd: root, timeout: 30000, maxBuffer: 16000000 },
    )
  ).stdout;
}
async function project(dir) {
  const id = await fs.realpath(dir);
  if (
    (await fs.realpath(
      (await git(id, "rev-parse", "--show-toplevel")).trimEnd(),
    )) !== id
  )
    throw Error("请选择 Git 仓库根目录");
  const branch =
    (
      await git(id, "symbolic-ref", "--short", "-q", "HEAD").catch(() => "")
    ).trim() || "HEAD";
  return { id, name: path.basename(id), branch };
}
async function head(root) {
  try {
    return (await git(root, "rev-parse", "--verify", "HEAD")).trim();
  } catch (e) {
    if ((await git(root, "rev-list", "--all", "--max-count=1")).trim()) throw e;
    return null;
  }
}
async function history(root) {
  if (!(await head(root))) return { items: [] };
  const fields = (
    await git(root, "log", "-100", "-z", "--format=%H%x00%s%x00%an")
  ).split("\0");
  const items = [];
  for (let i = 0; i + 2 < fields.length; i += 3)
    items.push({
      id: fields[i],
      subject: fields[i + 1],
      author: fields[i + 2],
    });
  return { items };
}
async function local(root, file) {
  const target = path.resolve(root, file);
  if (!target.startsWith(root + "/") || (await fs.realpath(target)) !== target)
    throw Error("跳过符号链接");
  const handle = await fs.open(
    target,
    require("node:fs").constants.O_RDONLY |
      require("node:fs").constants.O_NOFOLLOW |
      require("node:fs").constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit)
      throw Error("非普通文件或超过 3 MB");
    const bytes = await handle.readFile();
    if (bytes.includes(0)) throw Error("二进制文件");
    return bytes.toString();
  } finally {
    await handle.close();
  }
}
async function blob(root, rev, file) {
  const obj = rev + ":" + file;
  if (Number(await git(root, "cat-file", "-s", obj)) > limit)
    throw Error("超过 3 MB");
  const text = await git(root, "cat-file", "blob", obj);
  if (text.includes("\0")) throw Error("二进制文件");
  return text;
}
async function snapshot(root, revision) {
  const tip = await head(root);
  const work = revision === "work";
  const end = work ? null : revision === "latest" ? tip : revision;
  if (!work && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(end))
    throw Error("无效提交");
  const start = work
    ? tip
    : (await git(root, "rev-list", "--parents", "-1", end))
        .trim()
        .split(" ")[1];
  const range = work
    ? [start || "4b825dc642cb6eb9a060e54bf8d69288fbee4904"]
    : start
      ? [start, end]
      : ["--root", end];
  const diff = (format) =>
    git(
      root,
      ...(work ? ["diff"] : ["diff-tree", "--no-commit-id", "-r"]),
      format,
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      ...range,
      "--",
    );
  const stats = (await diff("--numstat")).split("\0");
  const names = (await diff("--name-status")).split("\0");
  const files = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const [a, b] = stats[i / 2].split("\t");
    files.push({
      path: names[i + 1],
      status: names[i],
      added: Number(a) || 0,
      removed: Number(b) || 0,
    });
  }
  if (work) {
    const untracked = (
      await git(root, "ls-files", "--others", "--exclude-standard", "-z")
    )
      .split("\0")
      .filter(Boolean);
    for (const file of untracked) {
      const entry = { path: file, status: "A", untracked: true };
      files.push(entry);
      if (untracked.length <= 100) {
        try {
          const text = await local(root, file);
          entry.added =
            text.split("\n").length - Number(text.endsWith("\n") || !text);
        } catch {
          /* read() reports non-text files when selected. */
        }
      }
    }
  }
  async function read(i) {
    const f = files[i];
    if (!f) throw Error("文件不存在");
    try {
      return {
        before:
          f.status === "A" || !start ? "" : await blob(root, start, f.path),
        after:
          f.status === "D"
            ? ""
            : work
              ? await local(root, f.path)
              : await blob(root, end, f.path),
      };
    } catch (e) {
      return { skip: e.message };
    }
  }
  return {
    data: {
      now: require("node:crypto").randomUUID(),
      head: end || tip || "新仓库",
      files,
    },
    read,
  };
}
module.exports = { project, history, snapshot };
