import test from "node:test";
import assert from "node:assert/strict";
import { ground, sceneOf, unpack, wire } from "./graph.mjs";
import { reference, resolveSpeech, trace } from "./timeline-model.mjs";
const files = [{ path: "ui.ts" }, { path: "cache.ts" }];
const docs = [
  { before: "legacy();", after: "load();\nif (ready) read();\nelse retry();\nreturn result;" },
  { after: "read();\nread();" },
];
const fetch = async (i) => docs[i];
const step = (line, match, from = [], role = "app") => ({
  i: 0,
  line,
  match,
  from,
  role,
  label: match,
  edge: "条件",
});
const branch = {
  title: "加载",
  kind: "分支",
  focus: 3,
  steps: [
    step(1, "load();"),
    step(2, "if (ready)", [0], "cache"),
    step(3, "retry();", [0], "retry"),
    step(4, "return result;", [1, 2]),
  ],
};
test("builds parallel branches and a join with location references", async () => {
  const { stories, dropped } = await ground([branch], files, fetch);
  assert.equal(dropped, 0);
  const s = sceneOf(stories[0], 0);
  assert.deepEqual(
    s.nodes.map((n) => n.col),
    [0, 1, 1, 2],
  );
  assert.equal(s.links.length, 4);
  assert.equal(trace(s, s.focus, "up").size, 4);
  assert.equal(trace(s, s.nodes[2], "down").size, 2);
  assert.equal(JSON.parse(reference(s, s.focus).ref).source.length, 3);
  assert.equal(resolveSpeech([s], "查看加载").scene, s);
  for (const a of s.nodes)
    for (const b of s.nodes)
      if (a !== b)
        assert.doesNotMatch(
          wire(
            a,
            b,
            (n) => n.col * 100,
            (n) => n.row * 48,
          ),
          /NaN/,
        );
});
test("dropped step cannot create a false shortcut", async () => {
  const { stories, dropped } = await ground(
    [{ steps: [step(1, "load();"), step(2, "made up", [0]), step(3, "retry();", [1])] }],
    files,
    fetch,
  );
  assert.equal(dropped, 1);
  assert.deepEqual(sceneOf(stories[0], 0).links, []);
});
test("rejects missing and ambiguous matches, supports deleted lines and unique relocation", async () => {
  const { stories, dropped } = await ground(
    [
      {
        steps: [
          { ...step(1, "legacy();"), old: true },
          step(19, "retry();"),
          { ...step(99, "read();"), i: 1 },
          { ...step(1, "load();"), file: "../bad" },
          null,
        ],
      },
    ],
    files,
    fetch,
  );
  assert.equal(dropped, 3);
  const s = sceneOf(stories[0], 0);
  assert.equal(reference(s, s.nodes[0]).side, "old");
  assert.equal(s.nodes[1].line, 3);
});
test("untrusted output cannot request arbitrary repository paths", async () => {
  let count = 0;
  const allowed = [...files];
  const { stories } = await ground(
    [
      {
        steps: [
          { file: "other.ts", line: 1, match: "go();" },
          { file: "unknown.ts", line: 1, match: "go();" },
        ],
      },
    ],
    allowed,
    async (i) => {
      assert.equal(i, 2);
      count++;
      return { after: "go();" };
    },
    async (f) => (f === "other.ts" ? allowed.push({ path: f }) - 1 : -1),
  );
  assert.equal(count, 1);
  assert.equal(stories[0].steps[0].file, "other.ts");
});
test("no executable graph markup or source-free model output", async () => {
  assert.deepEqual(unpack("not JSON"), {});
  assert.deepEqual((await ground([{ steps: [{}, null] }, null], files, fetch)).stories, []);
  assert.equal(unpack('~~~json\n{"answer":"ok","graph":null}\n~~~').answer, "ok");
});
