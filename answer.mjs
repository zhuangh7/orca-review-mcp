const location =
  /(?:\.\/)?(?:[\p{L}\d_@.+-]+\/)*[\p{L}\d_@+-]+(?:\.[\w+-]+)+(?:\s*[:：#]\s*L?|\s+L)\d+(?:[-–]L?\d+)?/gu;
export function splitRefs(s) {
  const out = [];
  let pos = 0;
  for (const m of s.matchAll(location)) {
    const raw = m[0],
      i = m.index;
    if (/[/\\:\w.-]/.test(s[i - 1] || "") || /^\d+(?:\.\d+)+[:：]/.test(raw)) continue;
    const [, file, start, end] =
      raw.match(/^(.*?)(?:\s*[:：#]\s*L?|\s+L)(\d+)(?:[-–]L?(\d+))?$/u) || [];
    if (!file || !+start || +start > 1e8 || file.split("/").includes("..")) continue;
    if (i > pos) out.push({ text: s.slice(pos, i) });
    out.push({ file: file.replace(/^\.\//, ""), line: +start, end: +end || +start, text: raw });
    pos = i + raw.length;
  }
  if (pos < s.length) out.push({ text: s.slice(pos) });
  return out;
}
export function candidates(paths, file) {
  if (paths.includes(file)) return [file];
  return paths.filter((p) => p.endsWith("/" + file));
}
const textOf = (n) => (n.type === "text" ? n.value : (n.children || []).map(textOf).join(""));
const tag = (tagName, properties, children) => ({ type: "element", tagName, properties, children });
export function structureAnswer() {
  return (root) => {
    function walk(n) {
      if (!n.children || ["pre", "a", "svg", "math"].includes(n.tagName)) return;
      if (n.tagName === "table") {
        const cells =
          n.children
            .find((c) => c.tagName === "thead")
            ?.children.find((c) => c.tagName === "tr")
            ?.children.filter((c) => c.tagName === "th") || [];
        for (const body of n.children.filter((c) => c.tagName === "tbody"))
          for (const row of body.children.filter((c) => c.tagName === "tr")) {
            row.children
              .filter((c) => c.tagName === "td")
              .forEach((c, i) => {
                c.properties["data-label"] = cells[i] ? textOf(cells[i]) : "";
              });
          }
      }
      n.children = n.children.flatMap((c) => {
        if (c.type !== "text") {
          walk(c);
          return [c];
        }
        return splitRefs(c.value).map((q) =>
          q.file
            ? tag("review-ref", { "data-file": q.file, "data-line": q.line, "data-end": q.end }, [
                { type: "text", value: q.text },
              ])
            : { type: "text", value: q.text },
        );
      });
    }
    walk(root);
    const stack = [{ rank: 0, children: [] }];
    for (const item of root.children) {
      if (/^h[1-6]$/.test(item.tagName)) {
        const rank = Number(item.tagName[1]);
        while (stack.at(-1).rank >= rank) stack.pop();
        const children = [tag("summary", {}, item.children)];
        stack.at(-1).children.push(tag("details", { open: true }, children));
        stack.push({ rank, children });
      } else stack.at(-1).children.push(item);
    }
    root.children = stack[0].children;
  };
}
