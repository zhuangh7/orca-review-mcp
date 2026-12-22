import assert from "node:assert/strict";
import test from "node:test";
import { checkEvidence } from "./evidence.mjs";
import { decodeAnswer } from "./html-answer.mjs";

const input =
  '<article><p>Claim<cite data-file="src/main.c" data-line="2" data-match="if (a &lt; b)" data-end="3" data-last="apply();"></cite><cite data-file="src/main.c" data-old="true" data-line="1" data-match="before();"></cite></p></article>';
const read = async () => ({ before: "before();", after: "begin();\nif (a < b)\n    apply();" });
test("ordered ranges use the cited revision and omit markup from speech", async () => {
  const parsed = decodeAnswer(input);
  assert.equal(parsed.speech, "Claim");
  let count = 0;
  const hits = await checkEvidence(parsed.citations, async () => {
    count++;
    return read();
  });
  assert.equal(count, 1);
  assert.deepEqual(
    hits.map((h) => [h.line, h.end, h.old]),
    [
      [2, 3, false],
      [1, 1, true],
    ],
  );
  assert.equal(hits[0].excerpt, "if (a < b)\n    apply();");
});
test("ambiguous matches, wrong end and invalid paths do not create a link", async () => {
  const base = decodeAnswer(input).citations[0];
  for (const patch of [
    { last: "unknown" },
    { end: NaN },
    { line: -1 },
    { match: "" },
    { end: 10 },
  ]) {
    assert.equal((await checkEvidence([{ ...base, ...patch }], read)).length, 0);
  }
  const duplicate = async () => ({ after: "noise\nnoise\nsameCall()\nsameCall()" });
  assert.equal(
    (await checkEvidence([{ ...base, match: "sameCall()", end: 0 }], duplicate)).length,
    0,
  );
  for (const file of ["../escape", "/system/path", "C:/path", "a\\b", "a/./b", "url://path"]) {
    let count = 0;
    await checkEvidence([{ ...base, file }], async () => {
      count++;
    });
    assert.equal(count, 0);
  }
});
test("only a unique relocated anchor can move an entire range", async () => {
  const [first] = decodeAnswer(input).citations;
  const moved = await checkEvidence([first], async () => ({
    after: "new line\n" + (await read()).after,
  }));
  assert.deepEqual([moved[0].line, moved[0].end], [3, 4]);
});
test("untrusted HTML cannot forge internal navigation components", () => {
  const parsed = decodeAnswer(
    '<article><p>Text<review-ref data-file="fake" data-line="3">Fake</review-ref><script>bad()</script></p></article>',
  );
  assert.doesNotMatch(JSON.stringify(parsed.tree), /review-ref|bad\(\)/);
  assert.equal(parsed.citations.length, 0);
});
