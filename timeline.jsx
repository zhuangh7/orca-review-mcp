import { sceneOf, wire } from "./graph.mjs";
import React, { useEffect, useState } from "react";
import { Workflow, ChevronDown, ChevronUp, ArrowRight, ArrowLeft } from "lucide-react";
import { resolveSpeech, reference, trace } from "./timeline-model.mjs";
export function useTimeline({ idx, jump, Target, Right, journey, send, now, returnToCode }) {
  const [mode, Mode] = useState("");
  const [history, History] = useState([]),
    [selection, Select] = useState(null),
    [opened, Open] = useState(true);
  useEffect(() => {
    History([]);
    Select(null);
    Open(true);
    Mode("");
  }, [now]);
  const scenes = history;
  const scene =
    scenes.find((s) => s.index === selection?.index) ||
    scenes.find((s) => s.nodes.some((n) => n.i === idx)) ||
    scenes[0];
  const node =
    scene?.nodes.find((x) => scene.index === selection?.index && x.id === selection.id) ||
    (scene?.focus.i === idx ? scene.focus : scene?.nodes.find((x) => x.i === idx) || scene?.focus);
  function update(result, answer) {
    const next = sceneOf(result.stories[0], crypto.randomUUID());
    next.follow = history.length > 0;
    next.dropped = result.dropped;
    if (next.nodes.length > 1) History((h) => [next, ...h.slice(0, 2)]);
    if (next.nodes.length === 1) {
      jump(next.focus.i);
      Target({ i: next.focus.i, line: next.focus.line, old: next.focus.old });
      Open(false);
    } else choose(next, next.focus);
    journey.explain(answer, next.focus.line, next.focus.file, next.focus.old);
    return next.nodes.length > 1 ? next.index : null;
  }
  const choose = (s, x, direction = "") => {
    returnToCode();
    Mode(direction);
    Open(true);
    Select({ index: s.index, id: x.id });
    jump(x.i);
    Target({ i: x.i, line: x.line, old: x.old });
    Right(true);
    journey.explain(x.detail, x.line, x.file, x.old);
  };
  useEffect(() => {
    if (!opened || !journey.point || !scene) return;
    if (!journey.focus.current) return;
    for (const s of [scene]) {
      const near = s.nodes.find((x) => x.i === idx && x.line === journey.point.line);
      if (near) {
        if (near !== node) Select({ index: s.index, id: near.id });
        return;
      }
    }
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
    if (/收起时序|关闭时序|收起关系|关闭关系/.test(raw)) {
      Open(false);
      return Promise.resolve("已收起关系图。");
    }
    const relative = opened && /上一个节点|下一个节点/.test(raw);
    const hit = /^(打开|显示|展开)(时序图|依赖图|关系图)[。]?$/.test(raw)
      ? { scene, n: node }
      : relative
        ? { scene, n: scene.nodes[scene.nodes.indexOf(node) + (raw.includes("上一") ? -1 : 1)] }
        : resolveSpeech(scenes, raw, scene);
    if (!hit && opened && node.i === idx && /^(这个节点|它|这一步)/.test(raw))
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
      if (!/画|怎|谁|为什|什么|如何|哪|能否|是否|吗|几|解释|讲讲|原因|如果|依赖于|[?？]/.test(raw))
        return n.detail;
      const reply = await send(raw, [reference(s, n)], false, true, { scene: s, node: n }, live);
      if (!live() || !reply) return;
      if (reply.spoken) return reply.spoken;
      journey.explain(reply, n.line, n.file, n.old);
      return reply;
    }
  }
  useEffect(() => {
    if (!opened || !scene) return;
    const tracks = document.querySelector(".tracks");
    const item = tracks?.querySelector("[aria-pressed=true]");
    if (item) {
      const t = tracks.getBoundingClientRect(),
        r = item.getBoundingClientRect();
      if (r.right > t.right || r.left < t.left) tracks.scrollLeft += r.left - t.left - t.width / 2;
    }
  }, [opened, scene, node]);
  if (!scene) return { command, update };
  const short = (s, m) => {
    let w = 0,
      t = "";
    for (const c of s) {
      w += c.charCodeAt(0) > 255 ? 2 : 1;
      if (w > m) return t + "…";
      t += c;
    }
    return t;
  };
  const rows = scene.rows,
    cols = 1 + Math.max(...scene.nodes.map((x) => x.col)),
    W = 126 + cols * 100,
    H = rows.length * 47 + 12;
  const x = (n) => 174 + n.col * 100,
    y = (n) => 29 + n.row * 47;
  const pos = scene.nodes.indexOf(node);
  const path = trace(scene, node, mode);
  const relations = scene.links
    .filter(([a, b]) => a === node.id || b === node.id)
    .map(([a, b, , edge]) => {
      const other = scene.nodes.find((t) => t.id === (a === node.id ? b : a));
      return (a === node.id ? "→ " : "← ") + other.label + (edge ? " (" + edge + ")" : "");
    })
    .join("   ");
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
          关系图{opened ? <ChevronUp /> : <ChevronDown />}
        </button>
        <strong title={scene.title}>{short(scene.title, 26)}</strong>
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
        <small>AI 推演{scene.dropped > 0 ? " · 已略过未匹配节点" : ""}</small>
      </div>
      {opened && (
        <>
          <div className="tracks">
            <svg
              viewBox={"0 0 " + W + " " + H}
              width="100%"
              style={{ minWidth: Math.min(460, W * 0.82), maxHeight: H * 1.16 }}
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
                    <title>{r}</title>
                    {short(r, 14)}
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
              {scene.links.map(([a, b, k = "seq", edge]) => {
                const m = scene.nodes.find((t) => t.id === a),
                  n = scene.nodes.find((t) => t.id === b);
                const d = wire(m, n, x, y);
                return (
                  <path
                    key={a + "-" + b}
                    opacity={path.has(a) && path.has(b) ? 1 : 0.13}
                    d={d}
                    markerEnd={"url(#tip-" + (k === "param" ? "config" : k) + ")"}
                    className={"wire " + k + (a === node.id || b === node.id ? " lit" : "")}
                  >
                    <title>{m.label + " → " + n.label + " · " + edge}</title>
                  </path>
                );
              })}
              {scene.nodes.map((t) => (
                <g
                  key={t.id}
                  opacity={path.has(t.id) ? 1 : 0.33}
                  data-node={t.id}
                  data-file={t.file}
                  data-side={t.old ? "a" : "b"}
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
                  <title>{t.label + " · " + t.detail + " · " + t.file + ":" + t.line}</title>
                  <rect x="-39" y="-14" rx="7" width="78" height="28" />
                  <text textAnchor="middle" y="4">
                    {short(t.label, 12)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
          <div className="nodeDetail">{node.detail}</div>
          <div className="timeFoot">
            <span title={scene.caption + " · " + relations}>{node.file.split("/").at(-1)}</span>
            <span className="grow" />
            <button
              aria-label="上一节点"
              disabled={!pos}
              onClick={() => choose(scene, scene.nodes[pos - 1])}
            >
              <ArrowLeft />
            </button>
            <button onClick={() => choose(scene, node)}>
              {node.label} · {node.old ? "旧 " : ""}L{node.line}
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
  function forTurn(id) {
    const s = scenes.find((x) => x.index === id);
    if (!s) return null;
    if (s === scene) return panel;
    return (
      <button className="savedDiagram" onClick={() => choose(s, s.focus)}>
        <Workflow />
        {s.title}
      </button>
    );
  }
  return { forTurn, command, update, context: opened ? reference(scene, node) : null };
}
