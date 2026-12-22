import { parse } from "./diff";
const api = window.review;
const digest = async (s) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
    (i) => i.toString(16).padStart(2, "0"),
  ).join("");
const clip = (s, n) => String(s || "").slice(0, n);
export async function analyze(data, get, live, report) {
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
    JSON.stringify(["guide-4", data.head, rows.map((r) => [r.path, r.hash])]),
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
    '正在初始化 code review。梳理整个补丁的业务意图，按需求而非文件划分 2-6 条可审查的因果主线。按数据流串起类型或字段、赋值、判断条件、下游调用、测试。每条主线选 2-5 个精准代码位置，尽量覆盖所有文件。解释改动前后的区别、缺少这一步的后果、审查时需要验证什么。禁止编造因果，区分事实和推测。只返回紧凑 JSON，无 Markdown。格式 {"title":"功能概括","stories":[{"title":"需求名称","why":"动机或行为变化","risk":"具体检查点","steps":[{"i":0,"line":12,"label":"动作短语","why":"该行如何承接上一步，必要性","edge":"数据或关系"}]}]}。i 对应 @文件序号，从0开始。行号必须引用所给变更行 +数字（仅删除时用 -数字的绝对值）。各字段使用中文，label 12 字内，说明各 55 字内。' +
    (partial || limited ? "部分文件仅提供摘要，不声称完整覆盖。" : "");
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
  const json = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1));
  const stories = [];
  for (const s of (json.stories || []).slice(0, 9)) {
    const steps = [];
    for (const t of (s.steps || []).slice(0, 9)) {
      const r = rows[Number(t.i)];
      if (!r || !Number.isInteger(t.line)) continue;
      const a = r.anchors
        .filter((a) => a.line === t.line)
        .sort((a, b) => Number(a.old) - Number(b.old))[0];
      if (!a) continue;
      steps.push({
        ...a,
        file: r.path,
        i: r.i,
        label: clip(t.label, 32) || a.label,
        why: clip(t.why, 200),
        edge: clip(t.edge, 24),
      });
    }
    if (steps.length)
      stories.push({
        title: clip(s.title, 50),
        why: clip(s.why, 210),
        risk: clip(s.risk, 190),
        steps,
      });
  }
  if (!stories.length) throw Error("未找到可核对的行号");
  guide = { title: clip(json.title, 64), stories };
  await api.guideCache(key, JSON.stringify(guide)).catch(() => {});
  return { ...guide, ...stats };
}
