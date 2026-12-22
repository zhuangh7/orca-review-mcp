export function mergeRefs(...lists) {
  const seen = new Set();
  return lists.flat().filter((q) => {
    const key = JSON.stringify([
      q.file,
      q.side,
      q.start,
      q.end,
      q.startColumn,
      q.endColumn,
      q.text,
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// Keep the source location for large selections without overflowing the review request.
export function selectionContext(refs) {
  const limit = Math.max(240, Math.floor(16000 / Math.max(1, refs.length)));
  return refs.map((q) =>
    q.ref.length <= limit
      ? q.ref
      : (q.side === "old" ? "[Diff: original]\n" : "") +
        q.file +
        ":" +
        q.start +
        "-" +
        q.end +
        "\n" +
        q.text.slice(0, limit / 2) +
        "\n[选区节选，请按完整行号核查]\n" +
        q.text.slice(-limit / 2),
  );
}
