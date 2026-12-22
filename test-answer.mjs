import assert from "node:assert/strict";
import test from "node:test";
import { decodeAnswer } from "./html-answer.mjs";
import { candidates, splitRefs } from "./answer.mjs";
function nodes(n) {
  return [n, ...(n.children || []).flatMap(nodes)];
}
test("only inert markup survives and speech uses the introduction", () => {
  const a = decodeAnswer(
    '<article><p onclick="bad()"><strong>Result</strong> &lt; 3</p><script>bad()</script><iframe src="bad"></iframe><svg onload="bad()"></svg><img src="bad"><a href="bad">link</a><pre>x.py:6</pre></article>',
  );
  assert.equal(a.speech, "Result < 3");
  assert.doesNotMatch(JSON.stringify(a.tree), /bad|onclick|review-ref|href/);
});
test("section, column labels and uncapped inline references", () => {
  const rows = Array.from(
    { length: 26 },
    (_, i) => "<tr><td>lib/file.ts:" + (i + 1) + "</td></tr>",
  ).join("");
  const all = nodes(
    decodeAnswer(
      "<article><h3>Results</h3><table><thead><tr><th>Source</th></tr></thead><tbody>" +
        rows +
        "</tbody></table></article>",
    ).tree,
  );
  assert.equal(all.filter((n) => n.tagName === "review-ref").length, 26);
  assert.equal(all.find((n) => n.tagName === "td").properties["data-label"], "Source");
  assert.ok(all.some((n) => n.tagName === "details"));
});
test("figure links and evidence deduplication", () => {
  const a = decodeAnswer(
    '<article><figure data-focus="1"><ol><li data-file="src/a.c" data-line="12">a.c:12</li><li data-file="b.c" data-line="9" data-from="0" data-match="i &lt; j">Check</li></ol></figure></article>',
  );
  assert.equal(nodes(a.tree).filter((n) => n.tagName === "review-ref").length, 2);
  assert.equal(a.graph.steps[1].match, "i < j");
  assert.deepEqual(a.graph.steps[1].from, [0]);
});
test("ambiguous names and unsafe paths", () => {
  assert.equal(candidates(["aa/x.ts", "bb/x.ts"], "x.ts").length, 2);
  assert.equal(splitRefs("../x.ts:2 /a/x.ts:4 127.0.0.1:3000").filter((x) => x.file).length, 0);
});
