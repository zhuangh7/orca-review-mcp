import { structuredPatch } from "diff";
export function parse(f, d, ctx = 5) {
  if (!d || d.skip || d.fail) return [];
  return (
    structuredPatch("a", "b", d.before, d.after, "", "", {
      context: ctx,
      timeout: 1500,
    })?.hunks.map((h) => {
      let a = h.oldStart,
        b = h.newStart;
      return {
        label:
          "@@ −" + h.oldStart + "," + h.oldLines + "  +" + h.newStart + "," + h.newLines + " @@",
        lines: h.lines.map((l) => {
          const sign = l[0],
            t = l.slice(1);
          return {
            a: sign === "+" || sign === "\\" ? null : a++,
            b: sign === "-" || sign === "\\" ? null : b++,
            t,
            sign,
          };
        }),
      };
    }) || []
  );
}
export function context(f, d, limit, refs) {
  if (!d || d.skip) return f.path + " 未载入";
  const hunks = parse(f, d, 8).map(
    (h) => h.label + "\n" + h.lines.map((l) => l.sign + l.t).join("\n"),
  );
  const around = refs
    .filter((x) => x.file === f.path || x.file === f.oldPath)
    .slice(0, 4)
    .map((x) => {
      const from = Math.max(0, x.start - 26);
      return (
        x.side +
        " L" +
        (from + 1) +
        "\n" +
        (x.side === "old" ? d.before : d.after)
          .split("\n")
          .slice(from, x.end + 25)
          .join("\n")
      );
    })
    .join("\n");
  if (!hunks.length && d.before !== d.after) return f.path + " [差异不可用]";
  const text = [around, ...hunks].join("\n");
  return (
    "\n--- " + f.path + "\n" + text.slice(0, limit) + (text.length > limit ? "\n[内容已截断]" : "")
  );
}
