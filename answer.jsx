import { decodeAnswer } from "./html-answer.mjs";
import React, { useState, useRef, useLayoutEffect, useMemo } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import {
  ArrowUpRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Search,
  Copy,
  Check,
  Maximize2,
  Minimize2,
  X,
} from "lucide-react";
import { structureAnswer } from "./answer.mjs";
export function Answer({ turn, visit, wide, setWide }) {
  const [query, Query] = useState(""),
    [filter, Filter] = useState(false),
    [copied, Copied] = useState(false),
    [fold, Fold] = useState(false),
    [msg, Msg] = useState(""),
    [match, Match] = useState(null);
  const box = useRef(),
    action = useRef();
  action.current = visit;
  const body = useMemo(() => {
    function Source({ node, children }) {
      const attrs = node.properties,
        file = attrs["data-file"],
        line = +attrs["data-line"];
      return (
        <button
          className="sourceLink"
          type="button"
          title={"打开 " + file + ":" + line}
          onClick={async (e) => {
            const target = e.currentTarget;
            Msg("");
            try {
              const result = await action.current(file, line);
              if (result) {
                Msg(result);
                return;
              }
              box.current?.querySelector("[data-chosen]")?.removeAttribute("data-chosen");
              target.setAttribute("data-chosen", "");
            } catch {
              Msg("无法打开源码，请检查仓库连接。");
            }
          }}
        >
          {children}
          <ArrowUpRight />
        </button>
      );
    }
    if (turn.html) {
      const render = (n, k) => {
        if (n.type === "text") return n.value;
        const kids = n.children.map(render);
        if (n.tagName === "review-ref")
          return (
            <Source key={k} node={n}>
              {kids}
            </Source>
          );
        if (n.tagName === "table")
          return (
            <div className="answerTable" key={k}>
              <table>{kids}</table>
            </div>
          );
        return React.createElement(
          n.tagName,
          { ...n.properties, key: k },
          ...(kids.length ? kids : []),
        );
      };
      return decodeAnswer(turn.answer).tree.children.map(render);
    }
    return (
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        rehypePlugins={[structureAnswer]}
        components={{
          "review-ref": Source,
          a: ({ children }) => <span>{children}</span>,
          img: () => null,
          table: ({ children }) => (
            <div className="answerTable">
              <table>{children}</table>
            </div>
          ),
          pre: ({ children }) => <pre tabIndex={0}>{children}</pre>,
        }}
      >
        {turn.answer}
      </Markdown>
    );
  }, [turn.answer, turn.html]);
  useLayoutEffect(() => {
    const root = box.current,
      q = query.trim().toLocaleLowerCase();
    let count = 0;
    const contains = (n) => !!n && n.textContent.toLocaleLowerCase().includes(q);
    for (const n of root.querySelectorAll("tbody tr, p, pre, li")) {
      const hits =
        contains(n) ||
        contains(n.closest("details")?.querySelector("summary") || { textContent: "" });
      n.hidden = !!q && !hits;
      if (!n.hidden && q) count++;
    }
    for (const n of root.querySelectorAll(".answerTable"))
      n.hidden = !!q && !n.querySelector("tbody tr:not([hidden])");
    for (const n of root.querySelectorAll("details")) {
      n.hidden = !!q && !contains(n);
      if (q) {
        n.open = true;
        if (contains(n.querySelector("summary"))) count++;
      }
    }
    Match(q ? count : null);
  }, [query, body]);
  function toggle() {
    const items = [...box.current.querySelectorAll("details")];
    const close = items.some((n) => n.open);
    for (const n of items) n.open = !close;
    Fold(close);
    box.current.scrollIntoView({ block: "nearest" });
  }
  function reset() {
    Filter(false);
    Query("");
    Fold(false);
  }
  return (
    <div className="answerWrap">
      <div className="answerTools">
        <strong>{turn.ai || "Codex"}</strong>
        <small title={turn.scope}>
          {turn.archived ? "上次回答 · 工作树可能已变化" : turn.scope}
        </small>
        <span className="grow" />
        <button
          title="查找回答"
          aria-pressed={filter}
          onClick={() => (filter ? reset() : Filter(true))}
        >
          <Search />
        </button>
        {/(?:^#{1,6} |<h[1-6]\b|<details\b)/im.test(turn.answer) && !query && (
          <button title={fold ? "展开全部" : "折叠全部"} onClick={toggle}>
            {fold ? <ChevronsUpDown /> : <ChevronsDownUp />}
          </button>
        )}
        <button title={wide ? "还原侧栏" : "展开阅读"} onClick={() => setWide(!wide)}>
          {wide ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button
          title={turn.html ? "复制回答源码" : "复制 Markdown"}
          onClick={async () => {
            await navigator.clipboard.writeText(turn.answer);
            Copied(true);
            setTimeout(() => Copied(false), 1500);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
      </div>
      {filter && (
        <div className="findAnswer">
          <Search />
          <input
            autoFocus
            value={query}
            placeholder="筛选段落或表格行"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                reset();
              }
            }}
            onChange={(e) => Query(e.target.value)}
          />
          <button title="清空搜索" onClick={reset}>
            <X />
          </button>
        </div>
      )}
      {msg && (
        <div className="answerWarning" role="status">
          {msg}
        </div>
      )}
      {match === 0 && <p>没有匹配的内容</p>}
      <div ref={box} className="answerBody">
        {body}
      </div>
    </div>
  );
}
