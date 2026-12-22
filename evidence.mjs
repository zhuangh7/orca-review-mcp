// Evidence is untrusted. Accept only exact repo paths and verifiable text anchors.
const clean = (s) => s.trim().replace(/\s+/g, " ");
export async function checkEvidence(citations, read) {
  const docs = new Map();
  const verified = [];
  for (const c of citations.slice(0, 80)) {
    const { file, line, old, match, end, last } = c;
    if (
      !file ||
      file.length > 500 ||
      /[:\\\0]/.test(file) ||
      file.split("/").some((p) => !p || p === ".." || p === ".") ||
      !Number.isSafeInteger(line) ||
      line < 1 ||
      !match?.trim() ||
      match.length > 500
    )
      continue;
    if (!docs.has(file)) {
      if (docs.size >= 12) continue;
      const doc = await read(file).catch(() => null);
      docs.set(file, doc);
    }
    const doc = docs.get(file);
    if (!doc || doc.fail || doc.skip) continue;
    const text = old ? doc.before : doc.after;
    if (typeof text !== "string") continue;
    const lines = text.split(/\r?\n/);
    const needle = clean(match);
    let n = line;
    if (!clean(lines[n - 1] || "").includes(needle)) {
      if (needle.length < 6) continue;
      let found = 0;
      for (let i = 0; i < lines.length; i++)
        if (clean(lines[i]).includes(needle)) {
          if (found) {
            found = 0;
            break;
          }
          found = i + 1;
        }
      if (!found) continue;
      n = found;
    }
    const stop = end ? end - line + n : n;
    if (
      !Number.isSafeInteger(end ?? 0) ||
      !Number.isSafeInteger(stop) ||
      stop < n ||
      stop > lines.length ||
      stop - n > 120
    )
      continue;
    if (stop !== n && (!last?.trim() || !clean(lines[stop - 1]).includes(clean(last)))) continue;
    verified[c.id] = {
      file,
      line: n,
      end: stop,
      old,
      excerpt: lines
        .slice(n - 1, stop)
        .join("\n")
        .slice(0, 450),
    };
  }
  return verified;
}
