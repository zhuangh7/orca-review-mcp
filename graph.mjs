const clip = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const array = (x) => (Array.isArray(x) ? x : []);
const clean = (s) => s.replace(/\s+/g, " ").trim();
export function unpack(raw) {
  const s = String(raw);
  try {
    return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)) || {};
  } catch {
    return {};
  }
}
export async function ground(input, files, get, extra) {
  const stories = [],
    seen = new Set(),
    docs = new Map();
  let dropped = 0;
  for (const s of array(input).slice(0, 6)) {
    const steps = [];
    for (const [order, t] of array(s?.steps).slice(0, 8).entries()) {
      dropped++;
      if (!t || typeof t !== "object") continue;
      const file = clip(t.file, 512);
      let i = file ? files.findIndex((f) => f.path === file) : t.i;
      if (i === -1 && file && extra) i = await extra(file);
      if (!Number.isInteger(i) || i < 0 || !files[i]) continue;
      const old = t.old === true || t.line < 0,
        key = i + ":" + old;
      if (!docs.has(key)) {
        const d = await get(i);
        docs.set(key, (old ? d?.before : d?.after)?.split("\n") || []);
      }
      const lines = docs.get(key),
        match = clean(clip(t.match, 240));
      let line = Math.abs(Number(t.line));
      if (!match || !Number.isInteger(line) || !line) continue;
      if (!clean(lines[line - 1] || "").includes(match)) {
        if (match.length < 5) continue;
        const hits = [];
        for (let j = 0; j < lines.length && hits.length < 2; j++)
          if (clean(lines[j]).includes(match)) hits.push(j + 1);
        if (hits.length !== 1) continue;
        line = hits[0];
      }
      if (steps.some((x) => x.i === i && x.line === line && x.old === old)) continue;
      steps.push({
        i,
        file: files[i].path,
        old,
        line,
        order,
        match,
        label: clip(t.label, 32) || match.slice(0, 15),
        why: clip(t.why, 240),
        role: clip(t.role, 24) || files[i].path.split("/").pop(),
        edge: clip(t.edge, 22),
        from: array(t.from)
          .filter((x) => Number.isInteger(x) && x >= 0 && x !== order)
          .slice(0, 8),
        excerpt: lines
          .slice(Math.max(0, line - 3), line + 2)
          .join("\n")
          .slice(0, 720),
      });
      dropped--;
    }
    if (!steps.length) continue;
    let title = clip(s.title, 32) || steps[0].label;
    if (seen.has(title)) title += " " + (stories.length + 1);
    seen.add(title);
    stories.push({
      title,
      kind: clip(s.kind, 9) || "关系",
      why: clip(s.why, 200),
      risk: clip(s.risk, 180),
      focus: s.focus,
      steps,
    });
  }
  return { stories, dropped };
}
export function sceneOf(s, index) {
  const rows = [],
    links = [],
    nodes = [],
    levels = new Map();
  for (const t of s.steps) {
    const row = rows.includes(t.role) ? rows.indexOf(t.role) : rows.push(t.role) - 1;
    const parents = s.steps.filter((x) => t.from.includes(x.order));
    let col = Math.max(0, ...parents.map((p) => (levels.get(p.order) ?? -1) + 1));
    while (nodes.some((n) => n.col === col && n.row === row)) col++;
    levels.set(t.order, col);
    for (const p of parents)
      links.push([
        "n" + p.order,
        "n" + t.order,
        /等待|同步|汇合|唤醒/.test(t.edge)
          ? "event"
          : /配置|条件|分支|判断/.test(t.edge)
            ? "config"
            : /数据|传|写|读|赋值/.test(t.edge)
              ? "sync"
              : "seq",
        t.edge,
      ]);
    nodes.push({ ...t, id: "n" + t.order, col, row, detail: t.why, aliases: [] });
  }
  return {
    title: s.title,
    kind: s.kind,
    rows,
    nodes,
    links,
    caption: s.kind + " · " + s.why,
    focus: nodes.find((n) => n.order === s.focus) || nodes[0],
    index,
  };
}
export function wire(a, b, x, y) {
  const u = x(a),
    v = x(b),
    r = y(a),
    t = y(b),
    d = Math.sign(t - r);
  if (a.col === b.col && Math.abs(a.row - b.row) === 1)
    return "M" + u + " " + (r + d * 14) + " V" + (t - d * 16);
  if (b.col === a.col + 1)
    return (
      "M" +
      (u + 39) +
      " " +
      r +
      " C" +
      (u + 53) +
      " " +
      r +
      " " +
      (v - 53) +
      " " +
      t +
      " " +
      (v - 42) +
      " " +
      t
    );
  const h = r + (d || -1) * 21;
  return "M" + (u + 39) + " " + r + " h9 V" + h + " H" + (v - 49) + " V" + t + " H" + (v - 42);
}
