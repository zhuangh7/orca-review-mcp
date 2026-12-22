import { schema, unpack } from "./graph.mjs";
import { parse } from "./diff";
const api = window.review;
const digest = async (s) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
    (i) => i.toString(16).padStart(2, "0"),
  ).join("");
const clip = (s, n) => String(s || "").slice(0, n);
export async function analyze(data, get, live, report, verify, provider) {
  const rows = [],
    files = data.files;
  let count = 0,
    next = 0;
  async function worker() {
    while (next < files.length && live()) {
      const i = next++,
        f = files[i],
        d = await get(i);
      if (!live()) return;
      const blocks = [],
        anchors = [];
      if (d && !d.skip && !d.fail) {
        for (const h of parse(f, d, 2)) {
          for (const l of h.lines) {
            if (!["+", "-"].includes(l.sign)) continue;
            const line = l.b || l.a,
              t = l.t.trim();
            if (t && line) anchors.push({ line, old: !l.b, label: clip(t, 80) });
            if (t) blocks.push(l.sign + line + " " + clip(t, 190));
          }
        }
      }
      rows[i] = {
        i,
        path: f.path,
        anchors,
        blocks,
        hash: await digest(d && !d.skip && !d.fail ? JSON.stringify([d.before, d.after]) : "skip"),
      };
      report("读取变更 " + ++count + " / " + files.length);
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  if (!live()) return;
  const key = await digest(
    JSON.stringify(["auto-graph-1", provider, data.head, rows.map((r) => [r.path, r.hash])]),
  );
  const available = rows.filter((r) => r.anchors.length);
  if (!available.length) throw Error("暂无可分析的文本变更");
  const limited = rows.length - available.length;
  let budget = 71000,
    partial = 0;
  const pieces = rows.map((r) => r.blocks.join("\n"));
  const sizes = pieces.map((s) => s.length);
  for (const i of sizes
    .map((_, i) => i)
    .sort((a, b) => sizes[a] - sizes[b])
    .map((i, k) => [i, k])) {
    const [j, k] = i;
    sizes[j] = Math.min(sizes[j], Math.floor(budget / (rows.length - k)));
    budget -= sizes[j];
  }
  const diff = rows
    .map((r, i) => {
      let s = pieces[i];
      if (s.length > sizes[i]) {
        partial++;
        const focus = r.blocks.filter((l) =>
          /\b(if|case|struct|class|return|typedef|enum|function|def|static|public|private)\b|[\w]+\s*\(/.test(
            l,
          ),
        );
        const chunks = focus.length ? focus : r.blocks,
          step = Math.max(1, Math.ceil(chunks.join("\n").length / Math.max(1, sizes[i])));
        s = chunks
          .filter((_, j) => !(j % step))
          .join("\n")
          .slice(0, sizes[i]);
      }
      return "@" + i + " " + r.path + "\n" + s;
    })
    .join("\n");
  const stats = { partial, limited, total: rows.length, key };
  let guide;
  try {
    guide = JSON.parse(await api.guideCache(key));
  } catch {}
  if (guide?.stories?.length) return { ...guide, ...stats };
  report("串联字段、条件与调用关系");
  const question =
    '分析整个patch，梳理2至4条不同的审查主线，按需求串起关键定义、调用点、分支或测试。每条主线生成一幅有源码依据的图。至少一条覆盖核心调用关系。只输出紧凑JSON，无Markdown，格式 {"title":"补丁概括","stories":[图对象,...]}。每个图至少包含一处变更。@数字是文件序号，+数字为新行号，-数字为旧行号。' +
    schema +
    (partial || limited ? "大文件为抽样，需自行查证。" : "");
  const prompt = JSON.stringify({
    project: "Code review",
    current: "补丁导览",
    guide: true,
    question,
    files: rows
      .map((r) => r.path)
      .join("\n")
      .slice(0, 5000),
    diff: diff.slice(0, 87000),
    selection: [],
    revision: data.head,
  });
  if (!live()) return;
  const answer = await api.ask(data.now, prompt, false, "guide");
  if (!live()) return;
  const json = unpack(answer);
  const result = await verify(json.stories);
  if (!result.stories.length) throw Error("AI 未返回可与源码匹配的节点，请重试");
  guide = { title: clip(json.title, 64), ...result };
  if (!result.stories.some((s) => s.steps.some((t) => t.i >= files.length)))
    await api.guideCache(key, JSON.stringify(guide)).catch(() => {});
  return { ...guide, ...stats };
}
