import React, { useEffect, useMemo, useState } from "react";
import { Workflow, ChevronDown, ChevronUp, ArrowRight, ArrowLeft } from "lucide-react";
import { bindScenes, resolveSpeech, reference, trace } from "./timeline-model.mjs";
export function useTimeline({ files, docs, idx, jump, Target, Right, journey, send, now }) {
  const [mode, Mode] = useState("");
  const [profiles, Profiles] = useState([]),
    [selection, Select] = useState(null),
    [opened, Open] = useState(false);
  useEffect(() => {
    window.review
      .timelines()
      .then(Profiles)
      .catch(() => {});
  }, []);
  useEffect(() => {
    Select(null);
    Open(false);
  }, [now]);
  const scenes = useMemo(() => bindScenes(profiles, files, docs), [profiles, files, docs]);
  const scene = scenes.find((s) => s.title === selection?.title) || scenes[0];
  const node = scene?.nodes.find((x) => x.id === selection?.id) || scene?.nodes[0];
  const choose = (s, x, direction = "") => {
    Mode(direction);
    Open(true);
    Select({ title: s.title, id: x.id });
    jump(x.i);
    Target({ i: x.i, line: x.line });
    Right(true);
    journey.explain(x.detail, x.line, x.file);
  };
  useEffect(() => {
    if (!opened || !journey.point || !scene) return;
    const near = scene.nodes.find((x) => x.i === idx && x.line === journey.point.line);
    if (near && near.line !== node.line && journey.focus.current)
      Select({ title: scene.title, id: near.id });
  }, [journey.point?.line, idx, opened, scene]);
  function command(raw, live) {
    if (!scenes.length) return;
    if (
      opened &&
      /^(?:只看|查看|显示|突出|追溯|看)(上游|下游|全部)(?:依赖|节点)?[。！]?$/.test(raw)
    ) {
      const m = raw.includes("上游") ? "up" : raw.includes("下游") ? "down" : "";
      Mode(m);
      return Promise.resolve(
        m ? "已突出" + (m === "up" ? "上游" : "下游") + "依赖。" : "已恢复全部节点。",
      );
    }
    if (/收起时序|关闭时序/.test(raw)) {
      Open(false);
      return Promise.resolve("已收起时序图。");
    }
    const relative = opened && /上一个节点|下一个节点/.test(raw);
    const hit = relative
      ? { scene, n: scene.nodes[scene.nodes.indexOf(node) + (raw.includes("上一") ? -1 : 1)] }
      : resolveSpeech(scenes, raw, scene);
    if (!hit && opened && node.i === idx && /^(这里|这个节点|它|这一步|为什么|如果)/.test(raw))
      return ask(scene, node);
    if (!hit) return;
    return ask(hit.scene, hit.n);
    async function ask(s, n) {
      if (!n) return "已到当前路径边界。";
      choose(
        s,
        n,
        /等谁|上游|汇合|等待怎么/.test(raw) ? "up" : /下游|谁在发布/.test(raw) ? "down" : "",
      );
      if (!/怎|谁|为什|什么|如何|哪|能否|是否|吗|几|解释|讲讲|原因|如果|依赖于|[?？]/.test(raw))
        return n.detail;
      const reply = await send(raw, [reference(s, n)], false, true, { scene: s, node: n });
      if (!live() || !reply) return;
      journey.explain(reply, n.line, n.file);
      return reply;
    }
  }
  if (!scene) return { command };
  const rows = scene.rows,
    cols = 1 + Math.max(...scene.nodes.map((x) => x.col)),
    W = 126 + cols * 100,
    H = rows.length * 47 + 12;
  const x = (n) => 174 + n.col * 100,
    y = (n) => 29 + n.row * 47;
  const pos = scene.nodes.indexOf(node);
  const path = trace(scene, node, mode);
  const focus = new Set([
    node.id,
    ...scene.links.filter(([a, b]) => a === node.id || b === node.id).flatMap(([a, b]) => [a, b]),
  ]);
  const panel = (
    <div className="timing">
      <div className="timeBar">
        <button
          className="timeToggle"
          aria-expanded={opened}
          onClick={() => (opened ? Open(false) : choose(scene, node))}
        >
          <Workflow />
          依赖时序{opened ? <ChevronUp /> : <ChevronDown />}
        </button>
        {scenes.map((s) => (
          <button
            key={s.title}
            aria-pressed={opened && scene === s}
            onClick={() => choose(s, s.nodes.at(-1))}
          >
            {s.title}
          </button>
        ))}
        <span className="grow" />
        {opened && (
          <div className="traceMode">
            {[
              ["", "全部"],
              ["up", "上游"],
              ["down", "下游"],
            ].map(([k, label]) => (
              <button key={k} aria-pressed={k === mode} onClick={() => Mode(k)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <small>静态推演</small>
      </div>
      {opened && (
        <>
          <div className="tracks">
            <svg
              viewBox={"0 0 " + W + " " + H}
              width="100%"
              style={{ minWidth: W * 0.84, maxHeight: H * 1.16 }}
              role="group"
              aria-label={scene.caption}
            >
              <defs>
                {["seq", "sync", "event", "config"].map((k) => (
                  <marker
                    key={k}
                    id={"tip-" + k}
                    markerWidth="6"
                    markerHeight="6"
                    refX="5"
                    refY="3"
                    orient="auto"
                  >
                    <path d="M0,0 L6,3 L0,6 Z" className={"ink " + k} />
                  </marker>
                ))}
              </defs>
              {rows.map((r, i) => (
                <g key={r}>
                  <rect
                    x="2"
                    y={y({ row: i }) - 20}
                    width={W - 4}
                    height="40"
                    rx="6"
                    className="track"
                  />
                  <text x="13" y={y({ row: i }) + 4}>
                    {r}
                  </text>
                  <line
                    x1="119"
                    x2={W - 10}
                    y1={y({ row: i })}
                    y2={y({ row: i })}
                    className="baseline"
                  />
                </g>
              ))}
              {scene.links.map(([a, b, k = "seq"]) => {
                const m = scene.nodes.find((t) => t.id === a),
                  n = scene.nodes.find((t) => t.id === b);
                const same = m.col === n.col,
                  dir = Math.sign(n.row - m.row);
                const ax = x(m) + (same ? 0 : 39),
                  ay = y(m) + (same ? dir * 14 : 0),
                  bx = x(n) - (same ? 0 : 41),
                  by = y(n) - (same ? dir * 16 : 0);
                const d =
                  k === "param"
                    ? "M" +
                      (x(m) + 39) +
                      " " +
                      ay +
                      " H" +
                      (x(m) + 46) +
                      " V" +
                      (by - 24) +
                      " H" +
                      (x(n) - 19) +
                      " V" +
                      (by - 16)
                    : !same && Math.abs(n.row - m.row) > 1
                      ? "M" +
                        ax +
                        " " +
                        ay +
                        " H" +
                        (ax + 7) +
                        " V" +
                        (by - dir * 7) +
                        " Q" +
                        (ax + 7) +
                        " " +
                        by +
                        " " +
                        (ax + 14) +
                        " " +
                        by +
                        " H" +
                        bx
                      : same || m.row === n.row
                        ? "M" + ax + " " + ay + " L" + bx + " " + by
                        : "M" +
                          ax +
                          " " +
                          ay +
                          " C" +
                          (ax + 16) +
                          " " +
                          ay +
                          " " +
                          (bx - 16) +
                          " " +
                          by +
                          " " +
                          bx +
                          " " +
                          by;
                return (
                  <path
                    key={a + "-" + b}
                    opacity={path.has(a) && path.has(b) ? 1 : 0.13}
                    d={d}
                    markerEnd={"url(#tip-" + (k === "param" ? "config" : k) + ")"}
                    className={"wire " + k + (a === node.id || b === node.id ? " lit" : "")}
                  />
                );
              })}
              {scene.nodes.map((t) => (
                <g
                  key={t.id}
                  opacity={path.has(t.id) ? 1 : 0.33}
                  data-node={t.id}
                  role="button"
                  tabIndex={0}
                  aria-label={t.label + " L" + t.line}
                  aria-pressed={t === node}
                  transform={"translate(" + x(t) + " " + y(t) + ")"}
                  className={
                    "timeNode " + (t === node ? "selected" : focus.has(t.id) ? "related" : "")
                  }
                  onClick={() => choose(scene, t)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") choose(scene, t);
                  }}
                >
                  <title>{t.detail + " · " + t.file + ":" + t.line}</title>
                  <rect x="-39" y="-14" rx="7" width="78" height="28" />
                  <text textAnchor="middle" y="4">
                    {t.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <div className="timeFoot">
            <span>{scene.caption}</span>
            <span className="grow" />
            <button
              aria-label="上一节点"
              disabled={!pos}
              onClick={() => choose(scene, scene.nodes[pos - 1])}
            >
              <ArrowLeft />
            </button>
            <button onClick={() => choose(scene, node)}>
              {node.label} · L{node.line}
            </button>
            <button
              aria-label="下一节点"
              disabled={pos === scene.nodes.length - 1}
              onClick={() => choose(scene, scene.nodes[pos + 1])}
            >
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </div>
  );
  return { panel, command, context: opened ? reference(scene, node) : null };
}
