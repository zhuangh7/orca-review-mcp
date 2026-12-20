import React from "react";
import { structuredPatch } from "diff";
import { formatSelectionReference } from "../src/renderer/src/components/editor/contextual-copy/selection-copy";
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
export function quote(box, f) {
  const s = window.getSelection();
  if (!s.rangeCount || s.isCollapsed || !box?.contains(s.anchorNode) || !box.contains(s.focusNode))
    return;
  const r = s.getRangeAt(0),
    parts = [];
  for (const row of box.querySelectorAll(".line code")) {
    if (!r.intersectsNode(row)) continue;
    const range = document.createRange();
    range.selectNodeContents(row);
    if (row.contains(r.startContainer)) range.setStart(r.startContainer, r.startOffset);
    if (row.contains(r.endContainer)) range.setEnd(r.endContainer, r.endOffset);
    const text = range.toString();
    if (!text && row.textContent) continue;
    const { a, b } = row.parentNode.dataset,
      side = b ? "new" : "old",
      n = Number(b || a);
    if (!n) continue;
    const prev = parts.at(-1);
    if (prev && prev.side === side && prev.end + 1 === n) {
      prev.end = n;
      prev.text += "\n" + text;
    } else parts.push({ side, text, start: n, end: n });
  }
  if (!parts.some((x) => x.text.trim())) return;
  return parts.map((p) => {
    const file = p.side === "old" ? f.oldPath || f.path : f.path;
    return {
      ...p,
      file,
      ref:
        (p.side === "old" ? "[Diff: original]\n" : "") +
        formatSelectionReference({
          relativePath: file,
          language: file.split(".").pop(),
          selectedText: p.text,
          selection: {
            startLineNumber: p.start,
            endLineNumber: p.end,
            startColumn: 1,
            endColumn: 2,
          },
        }),
    };
  });
}
const pattern =
  /(\/\/.*|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:if|else|for|while|switch|case|return|static|const|void|unsigned|extern|sizeof|true|false|null|NULL|class|public|private|import|from|struct|enum|typedef|int|float|double|char|long|bool|uint\d+_t|def|async|await|let|function|export|break|continue|auto)\b|\b(?:0x[\da-fA-F]+|\d+)\b)/g;
export function highlight(t) {
  return t.split(pattern).map((x, i) =>
    i % 2 ? (
      <span key={i} className={x.startsWith("/") ? "note" : /^["']/.test(x) ? "string" : "keyword"}>
        {x}
      </span>
    ) : (
      x
    ),
  );
}
export const Lines = React.memo(({ hunks }) =>
  hunks.map((h, k) => (
    <section key={k}>
      <div className="hunk">{h.label}</div>
      {h.lines.map(({ a, b, t, sign }, i) => (
        <div
          className={"line " + (sign === "+" ? "insert" : sign === "-" ? "delete" : "")}
          data-a={a}
          data-b={b}
          key={i}
        >
          <i>{a}</i>
          <i>{b}</i>
          <i>{sign}</i>
          <code>{highlight(t)}</code>
        </div>
      ))}
    </section>
  )),
);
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
