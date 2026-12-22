import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  ArrowDown,
  CornerDownRight,
  ScanLine,
  Route,
  MessageSquare,
  CheckCircle2,
  X,
  LoaderCircle,
} from "lucide-react";
import { number } from "./voice";
const base = (p) => p.split("/").pop();
export function useJourney({
  guide,
  f,
  idx,
  doc,
  code,
  jump,
  Target,
  Right,
  progress,
  planning,
  guideError,
  retry,
  chat,
  thinking,
  data,
  ready,
}) {
  const [chosen, C] = useState(0),
    [step, K] = useState(0),
    [history, H] = useState(false),
    [point, P] = useState(null),
    [note, N] = useState(null),
    [collapsed, Fold] = useState(false);
  const [expanded, Expand] = useState(false),
    [dismissed, Dismiss] = useState(false);
  const onStep = useRef(null),
    pinned = useRef(null),
    focus = useRef(null);
  const stories = guide?.stories || [],
    story = stories[chosen],
    node = story?.steps[step];
  const relevant = stories
    .map((s, i) => ({ s, i }))
    .filter((x) => x.s.steps.some((t) => t.i === idx));
  const reset = () => {
    Expand(false);
    Dismiss(false);
    N(null);
    H(false);
    Fold(false);
  };
  useEffect(() => {
    C(0);
    K(0);
    reset();
    pinned.current = null;
  }, [data.now]);
  function go(a, b = 0) {
    const n = stories[a]?.steps[b];
    if (!n) return;
    reset();
    Right(true);
    C(a);
    K(b);
    pinned.current = n;
    onStep.current?.(a, n);
    jump(n.i);
    Target({ i: n.i, line: n.line, old: n.old });
    return n;
  }
  useEffect(() => {
    const box = code.current;
    if (!box || !f || !doc) return;
    let timer, marked;
    focus.current = null;
    P(null);
    const entries = stories
      .flatMap((s, a) => s.steps.map((t, b) => ({ ...t, a, b })))
      .filter((x) => x.i === idx);
    function update(clicked) {
      if (!box.isConnected) return;
      const rect = box.getBoundingClientRect(),
        mid = rect.top + rect.height / 2;
      const element = (n) =>
        box.querySelector("[data-" + (n.old ? "a" : "b") + '="' + n.line + '"]');
      const y = (e) => e?.getBoundingClientRect().top + 11;
      const visible = (e) => e && y(e) > rect.top && y(e) < rect.bottom;
      if (clicked) {
        focus.current = clicked;
        Dismiss(false);
      }
      if (!visible(focus.current)) focus.current = null;
      const pick = focus.current;
      const line = +(pick?.dataset.b || pick?.dataset.a || 0);
      const candidates = entries
        .map((n) => ({ ...n, el: element(n) }))
        .filter((n) => visible(n.el));
      const dist = (n) => Math.abs(y(n.el) - (pick ? y(pick) : mid));
      let hit =
        candidates.find((n) => pinned.current && stories[n.a].steps[n.b] === pinned.current) ||
        candidates.sort((a, b) => dist(a) - dist(b))[0];
      if (hit) {
        C(hit.a);
        K(hit.b);
      } else if (entries.length && clicked) {
        const n = entries.sort((a, b) => Math.abs(a.line - line) - Math.abs(b.line - line))[0];
        C(n.a);
        K(n.b);
      }
      marked?.classList.remove("guideFocus");
      const target = note?.file === f.path && note.line ? element(note) : null;
      marked = pick || (visible(target) ? target : hit?.el);
      if (marked) {
        marked.classList.add("guideFocus");
        P({ line: +(marked.dataset.b || marked.dataset.a), top: y(marked), right: rect.right });
      } else P(null);
    }
    function scroll() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        focus.current = null;
        update();
        pinned.current = null;
      }, 160);
    }
    function click(e) {
      const row = e.target.closest(".line");
      if (row) {
        pinned.current = null;
        update(row);
        H(false);
        Fold(false);
        N(null);
      }
    }
    const watcher = new ResizeObserver(() => update());
    watcher.observe(box);
    const frame = requestAnimationFrame(() => update());
    box.addEventListener("scroll", scroll);
    box.addEventListener("click", click);
    return () => {
      watcher.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      box.removeEventListener("scroll", scroll);
      box.removeEventListener("click", click);
      marked?.classList.remove("guideFocus");
    };
  }, [idx, doc, guide, note?.line, note?.file, note?.old]);
  function explain(text, line, file = f?.path, old = false) {
    Expand(false);
    Dismiss(false);
    Right(true);
    H(false);
    Fold(false);
    N({ text, line, file, old });
  }
  function command(v) {
    const list = relevant.length ? relevant : stories.map((s, i) => ({ s, i }));
    const match = v.match(
      /^(?:我们)?(?:先)?(?:从|看|讲|开始|进入|切到|跳到|先看)*第([零一二三四五六七八九十\d]+)(?:个|条)?(?:需求|主线|改动|功能)(?:开始|看|讲|吧)*$/,
    );
    const overview = /(文件|这块|这里).*(几|哪些|什么).*(需求|改动|功能)|有几个需求/.test(v);
    if (/哪些函数|实现了什么|支持哪些|具体功能/.test(v)) return;
    if (!match && !overview && !/^(下一个需求|上一个需求|下一步|上一步|继续看|下一个改动)$/.test(v))
      return;
    if (!stories.length)
      return planning ? "正在梳理变更，你可以先阅读代码。" : "暂时没有可用主线。";
    if (overview) {
      if (!relevant.length) return;
      const text =
        "这个文件涉及 " +
        list.length +
        " 条主线。" +
        list.map(({ s }, i) => i + 1 + "，" + s.title + "。" + s.why).join("\n");
      explain(text, point?.line);
      return text;
    }
    let a = chosen,
      b = step;
    if (match) {
      const entry = list[number(match[1]) - 1];
      if (!entry) return "当前范围内只有 " + list.length + " 条主线。";
      a = entry.i;
      b = Math.max(
        0,
        entry.s.steps.findIndex((n) => n.i === idx),
      );
    } else if (/需求/.test(v)) {
      a += v.startsWith("上") ? -1 : 1;
      b = 0;
    } else b += v.startsWith("上") ? -1 : 1;
    const n = go(a, b);
    return n ? stories[a].title + "。" + n.label + "。" + n.why : "已经到达这条主线的边界。";
  }
  const activeNote =
    note?.file === f?.path && (!point || !note.line || Math.abs(point.line - note.line) < 20)
      ? note
      : null;
  const at = activeNote?.line || point?.line;
  const here = node?.i === idx && point && Math.abs(node.line - point.line) <= 18;
  useEffect(() => {
    if (history) return;
    const el = document.querySelector(
      activeNote ? ".nearAnswer" : ".causal button[aria-pressed=true]",
    );
    if (el && (activeNote || here)) el.scrollIntoView({ block: "nearest" });
  }, [step, chosen, history, activeNote, here]);
  function incoming(n) {
    const names = story.steps.filter((t) => n.from.includes(t.order)).map((t) => t.label);
    return names.length ? (
      <div className="edge" title={names.join("、")}>
        {names.join("、")} → {n.edge || "关联"}
      </div>
    ) : null;
  }
  const floating = !!(
    point &&
    (here || activeNote) &&
    !dismissed &&
    !expanded &&
    !history &&
    !collapsed
  );
  useEffect(() => {
    Dismiss(false);
  }, [idx, chosen, step]);
  const content = (
    <div className={"journey " + (history ? "archived" : "")}>
      <div className="journeyTabs">
        <button aria-pressed={!history} onClick={() => H(false)}>
          <Route />
          审查主线
        </button>
        <button aria-pressed={history} onClick={() => H(true)}>
          <MessageSquare />
          对话 {chat.length || ""}
        </button>
      </div>
      {!history && (
        <div className={"guideScroll " + (floating ? "withFloat" : "")}>
          {planning && (
            <div className="planning">
              <LoaderCircle className="spin" />
              {progress || "准备补丁导览"}
            </div>
          )}
          {guideError && (
            <div className="planning">
              {guideError.slice(0, 110)}
              <button onClick={retry}>重试</button>
            </div>
          )}
          {guide && (
            <>
              <div className="patchTitle">{guide.title}</div>
              <div className="scopeHint">
                {guide.total} 个文件 · {stories.length} 条主线
                {guide.partial ? " · " + guide.partial + " 份摘要" : ""}
                {guide.limited ? " · " + guide.limited + " 份无文本" : ""}
              </div>
              <button
                className="storyPicker"
                onClick={() => Expand(!expanded)}
                aria-expanded={expanded}
              >
                <Route />
                {story?.title}
                <span className="grow" />
                {expanded ? "收起" : "全部主线"}
                <ChevronRight />
              </button>
              {(!floating || expanded) && (
                <div className="storyList">
                  {stories.map((s, i) => (
                    <button key={i} aria-pressed={chosen === i} onClick={() => go(i)}>
                      <b>{String(i + 1).padStart(2, "0")}</b>
                      <span>{s.title}</span>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {floating && (
            <div className="floatLane">
              <div className="floatGuide" style={{ "--anchor": point.top + "px" }}>
                <div className="floatHead">
                  <ScanLine />
                  <strong>{activeNote ? "针对这段代码" : "此处变更"}</strong>
                  <span>
                    {base(f.path)} · L{at}
                  </span>
                  <button title="展开完整路径" onClick={() => Dismiss(true)}>
                    <X />
                  </button>
                </div>
                {activeNote && <div className="spokenAnswer">{activeNote.text}</div>}
                {here && (!activeNote || activeNote.line === node.line) && (
                  <>
                    <div className="miniChain">
                      {story.steps.map((t, k) => (
                        <React.Fragment key={k}>
                          {k > 0 && t.from.includes(story.steps[k - 1].order) && (
                            <div className="lineEdge" />
                          )}
                          <button
                            aria-pressed={k === step}
                            onClick={() => go(chosen, k)}
                            title={t.label + " · " + base(t.file) + ":" + t.line}
                          >
                            {k + 1}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                    <div className="closeFlow">
                      {story.steps.map(
                        (t, k) =>
                          (k === step ||
                            node.from.includes(t.order) ||
                            t.from.includes(node.order)) && (
                            <React.Fragment key={k}>
                              {incoming(t)}
                              <button aria-pressed={k === step} onClick={() => go(chosen, k)}>
                                <span>{t.label}</span>
                                <small>
                                  {base(t.file)} · {t.old ? "旧 " : ""}L{t.line}
                                </small>
                              </button>
                              {k === step && !activeNote && (
                                <div className="stepReason">{t.why}</div>
                              )}
                            </React.Fragment>
                          ),
                      )}
                    </div>
                  </>
                )}
                <div className="floatNav">
                  <button onClick={() => Dismiss(true)}>完整路径</button>
                  <span className="grow" />
                  <button disabled={!step} onClick={() => go(chosen, step - 1)}>
                    上一步
                  </button>
                  <button
                    disabled={!here || step + 1 >= story?.steps.length}
                    onClick={() => go(chosen, step + 1)}
                  >
                    下一步 →
                  </button>
                </div>
              </div>
            </div>
          )}
          {!floating && activeNote && (
            <div className="nearAnswer">
              <button title="收起回答" onClick={() => N(null)}>
                <X />
              </button>
              <strong>当前回答 {at ? " · L" + at : ""}</strong>
              <div>{activeNote.text}</div>
            </div>
          )}
          {thinking && (
            <div className="planning">
              <LoaderCircle className="spin" />
              {thinking}
            </div>
          )}
          {!floating && story && (
            <section className={"flowCard " + (here ? "following" : "")}>
              <button className="flowHeading" onClick={() => Fold(!collapsed)}>
                <ScanLine />
                {here ? "此处变更" : "改动路径"} · {step + 1} / {story.steps.length}
                <span className="grow" />
                {collapsed ? "展开" : "收起"}
              </button>
              {!collapsed && (
                <>
                  <p>{story.why}</p>
                  <div className="causal">
                    {story.steps.map((n, i) => (
                      <React.Fragment key={i}>
                        {incoming(n)}
                        <button onClick={() => go(chosen, i)} aria-pressed={i === step}>
                          <i />
                          <div>
                            <strong>{n.label}</strong>
                            <small>
                              {base(n.file)} · {n.old ? "旧 " : ""}L{n.line}
                            </small>
                            {i === step && <span>{n.why}</span>}
                          </div>
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                  {story.risk && (
                    <div className="risk">
                      <CheckCircle2 />
                      <div>
                        <strong>审查时确认</strong>
                        {story.risk}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
          {!guide && !planning && !guideError && <p>选择代码，按住空格提问。</p>}
        </div>
      )}
    </div>
  );
  const tip =
    floating &&
    createPortal(
      <button
        className="edgeBadge"
        style={{ left: point.right - 6, top: point.top }}
        onClick={() => {
          Right(true);
          H(false);
        }}
        title={activeNote?.text || node?.why}
      >
        <CornerDownRight />
        {activeNote ? "回答" : step + 1}
      </button>,
      document.body,
    );
  return { content, tip, onStep, history, H, explain, command, focus, point, node, story, here };
}
