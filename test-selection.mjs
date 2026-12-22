import test from "node:test";
import assert from "node:assert/strict";
import { mergeRefs, selectionContext } from "./selection.mjs";
const ref = {
  file: "src/lib.js",
  side: "new",
  start: 8,
  end: 8,
  startColumn: 2,
  endColumn: 5,
  text: "run",
  ref: "src/lib.js:8\nrun",
};
test("live selection and pins keep their own state, duplicate ranges send once", () => {
  const pins = [ref, { ...ref, start: 10, end: 10 }];
  const live = [{ ...ref }];
  const merged = mergeRefs(live, pins);
  assert.deepEqual(merged, pins);
  assert.notEqual(merged, pins);
  assert.equal(live.length, 1);
  assert.equal(pins.length, 2);
  assert.equal(mergeRefs([], pins).length, 2);
});
test("old and new sides, columns, source paths and changed text stay distinct", () => {
  const others = [
    { side: "old" },
    { startColumn: 6, endColumn: 9 },
    { file: "lib.js" },
    { text: "ran" },
  ];
  assert.equal(
    mergeRefs(
      [ref],
      others.map((o) => ({ ...ref, ...o })),
    ).length,
    5,
  );
});
test("oversized selections keep line and revision metadata without dropping pins", () => {
  const text = "begin" + " ".repeat(50000) + "finish";
  const [large, pin] = selectionContext([{ ...ref, side: "old", end: 3400, text, ref: text }, ref]);
  assert.match(large, /original/);
  assert.match(large, /src\/lib.js:8-3400/);
  assert.match(large, /begin.*finish/s);
  assert.ok(large.length < 9000);
  assert.equal(pin, ref.ref);
});
