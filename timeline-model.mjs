const norm = (s) => s.toLowerCase().replace(/[\s，。？！、.?!/]/g, "");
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
  const n = target || scene.focus || scene.nodes.at(-1);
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
        side: x.old ? "old" : "new",
        code: x.excerpt,
      })),
      note: "这些关系是待核实的静态推断，请检查真实实现。",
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
