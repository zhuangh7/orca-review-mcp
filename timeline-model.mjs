const norm = (s) => s.toLowerCase().replace(/[\s，。？！、.?!/]/g, "");
export function bindScenes(profiles, files, docs) {
  const lines = new Map();
  return profiles.flatMap((s) => {
    if (
      !Array.isArray(s.nodes) ||
      !s.nodes.length ||
      s.nodes.length > 32 ||
      !s.rows?.length ||
      !Array.isArray(s.links)
    )
      return [];
    const nodes = s.nodes.map((n) => {
      const i = files.findIndex((f) => f.path === n.file);
      if (
        i < 0 ||
        !docs[i]?.after ||
        !n.match ||
        !s.rows[n.row] ||
        !Number.isInteger(n.col) ||
        n.col < 0 ||
        n.col > 15
      )
        return null;
      if (!lines.has(i)) lines.set(i, docs[i].after.split("\n"));
      const src = lines.get(i);
      let line = n.line;
      if (!src[line - 1]?.includes(n.match)) {
        const hits = src.flatMap((x, j) => (x.includes(n.match) ? [j + 1] : []));
        if (hits.length !== 1) return null;
        line = hits[0];
      }
      return {
        ...n,
        i,
        line,
        excerpt: src
          .slice(Math.max(0, line - 3), line + 2)
          .join("\n")
          .slice(0, 650),
      };
    });
    if (nodes.includes(null)) return [];
    const ids = new Set(nodes.map((n) => n.id));
    if (
      ids.size !== nodes.length ||
      s.links.some(([a, b]) => !ids.has(a) || !ids.has(b) || a === b)
    )
      return [];
    return [{ ...s, nodes }];
  });
}
export function resolveSpeech(scenes, text, current) {
  const v = norm(text);
  const score = (x) =>
    [x.title || x.label, ...(x.aliases || [])].reduce(
      (m, a) => (a && v.includes(norm(a)) ? Math.max(m, norm(a).length) : m),
      0,
    );
  const find = (xs) => xs.filter(score).sort((a, b) => score(b) - score(a))[0];
  let scene = find(scenes);
  const target = find((scene ? [scene] : scenes).flatMap((s) => s.nodes));
  scene = scene || scenes.find((s) => s.nodes.includes(target));
  if (!scene && /时序|依赖图/.test(v)) scene = current || scenes[0];
  if (!scene) return;
  const n = target || scene.nodes.at(-1);
  return { scene, n };
}
export function reference(scene, n) {
  const links = scene.links.filter(([a, b]) => a === n.id || b === n.id);
  const near = scene.nodes.filter(
    (x) =>
      x === n || n.evidence?.includes(x.id) || links.some(([a, b]) => a === x.id || b === x.id),
  );
  return {
    file: n.file,
    side: n.old ? "old" : "new",
    start: n.line,
    end: n.line,
    text: scene.title + " · " + n.label + " · L" + n.line,
    ref: JSON.stringify({
      scenario: scene.caption,
      focus: n.id,
      links,
      source: near.map((x) => ({
        id: x.id,
        label: x.label,
        lane: scene.rows[x.row],
        file: x.file,
        line: x.line,
        code: x.excerpt,
      })),
      note: "静态逻辑模型，非实测。请区分配置、提交、数据就绪与设备执行，按代码核实。",
    }),
  };
}
export function trace(scene, focus, mode) {
  const ids = new Set([focus.id]);
  if (!mode) return new Set(scene.nodes.map((n) => n.id));
  for (let i = 0; i < scene.nodes.length; i++) {
    const size = ids.size;
    for (const [a, b] of scene.links) {
      if (mode === "up" && ids.has(b)) ids.add(a);
      if (mode === "down" && ids.has(a)) ids.add(b);
    }
    if (ids.size === size) break;
  }
  return ids;
}
