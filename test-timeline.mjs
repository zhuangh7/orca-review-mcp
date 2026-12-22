import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { bindScenes, reference, resolveSpeech, trace } from "./timeline-model.mjs";
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
const file = "examples/flow.c",
  source = read(file),
  profiles = JSON.parse(read("timelines.json"));
const bind = (after, p = profiles) => bindScenes(p, [{ path: file }], [{ after }]);
const scenes = bind(source);
test("each node resolves to the expected file and source text", () => {
  assert.equal(scenes.length, 3);
  for (const s of scenes)
    for (const n of s.nodes) {
      assert.equal(n.i, 0);
      assert.ok(source.split("\n")[n.line - 1].includes(n.match));
    }
});
test("relocation requires a unique match, missing files or invalid edges hide a scene", () => {
  assert.equal(bind("\n" + source)[0].nodes[0].line, profiles[0].nodes[0].line + 1);
  assert.equal(bind("\n" + source + source).length, 0);
  assert.equal(bind(source.replace("wait_ready();", "")).length, 2);
  assert.deepEqual(bindScenes(profiles, [], []), []);
  assert.deepEqual(bind(source, [{ ...profiles[0], links: [["pub", "missing"]] }]), []);
});
test("speech switches diagrams and supplies adjacent source context", () => {
  const { scene, n } = resolveSpeech(scenes, "等待端在等谁？", scenes[2]);
  assert.equal(n.id, "wait");
  const ref = reference(scene, n);
  assert.equal(ref.start, n.line);
  const data = JSON.parse(ref.ref);
  assert.equal(data.focus, "wait");
  assert.ok(data.source.some((s) => s.id === "pub" && s.code.includes("publish_ready();")));
  assert.equal(resolveSpeech(scenes, "双核汇合", scene).n.id, "join");
  assert.equal(resolveSpeech(scenes, "跨流事件", scene).n.id, "event");
  assert.equal(resolveSpeech(scenes, "搜索其他文件", scene), undefined);
});
test("directional traversal includes fork inputs and respects the focus", () => {
  const s = scenes[0],
    n = s.nodes.find((n) => n.id === "wait");
  assert.deepEqual(trace(s, n, "up"), new Set(["prep", "submit", "pub", "wait"]));
  assert.deepEqual(trace(s, n, "down"), new Set(["wait", "consume"]));
  assert.deepEqual(
    trace(scenes[2], scenes[2].nodes.at(-1), "up"),
    new Set(["left", "right", "join"]),
  );
});
