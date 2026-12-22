import { decodeAnswer } from "./html-answer.mjs";
import React, { useState, useRef, useLayoutEffect, useMemo } from "react";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import { ArrowUpRight, ChevronsDownUp, ChevronsUpDown, Search, Copy, Check, X } from "lucide-react";
import { structureAnswer } from "./answer.mjs";
const Diagram = React.createContext(null);
function InlineDiagram() {
  return React.useContext(Diagram);
}
export function Answer({ turn, visit, diagram, preview }) {
  const [query, Query] = useState(""),
    [filter, Filter] = useState(false),
    [copied, Copied] = useState(false),
    [fold, Fold] = useState(false),
    [msg, Msg] = useState(""),
    [match, Match] = useState(null);
  const box = useRef(),
    action = useRef();
  action.current = visit;
  const hasDiagram = !!diagram;
  const body = useMemo(() => {
    function Source({ node, children }) {
      const attrs = node.properties,
        file = attrs["data-file"],
        line = +attrs["data-line"];
      return (
        <button
          data-file={file}
          data-line={line}
          data-end={attrs["data-end"] || line}
          data-old={attrs["data-old"] || "false"}
          className="sourceLink"
          type="button"
          title={"打开 " + file + ":" + line + (attrs.excerpt ? "\n" + attrs.excerpt : "")}
          onClick={async (e) => {
            const target = e.currentTarget;
            Msg("");
            try {
              const result = await action.current(file, line, {
                old: target.dataset.old === "true",
                end: Number(target.dataset.end),
                target,
              });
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
        if (n.tagName === "figure" && hasDiagram) return <InlineDiagram key={k} />;
        if (n.tagName === "review-evidence") {
          const v = turn.evidence?.[n.properties.id];
          if (!v)
            return (
              <small key={k} className="unverified">
                未核实
              </small>
            );
          const attrs = {
            excerpt: v.excerpt,
            "data-file": v.file,
            "data-line": v.line,
            "data-end": v.end,
            "data-old": String(v.old),
          };
          return (
            <Source key={k} node={{ properties: attrs }}>
              {v.old ? "旧 " : ""}
              {v.file.split("/").pop()}:{v.line}
              {v.end !== v.line ? "–" + v.end : ""}
            </Source>
          );
        }
        if (n.tagName === "review-ref")
          return turn.archived ? (
            <Source key={k} node={n}>
              {kids}
            </Source>
          ) : (
            <span key={k} className="unverified" title="缺少源码锚点">
              {kids} · 未核实
            </span>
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
  }, [turn.answer, turn.html, hasDiagram, turn.evidence]);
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
  useLayoutEffect(() => {
    const root = box.current,
      disposers = [];
    for (const el of root.querySelectorAll("p,li,tr,blockquote")) {
      if (el.closest(".timing")) continue;
      const links = [...el.querySelectorAll(".sourceLink")].filter(
        (n) => n.closest("p,li,tr,blockquote") === el,
      );
      if (!links.length) {
        if (
          turn.html &&
          !turn.archived &&
          !el.closest("figure,thead") &&
          !el.querySelector(".unverified,.sourceLink") &&
          el.textContent.trim()
        )
          el.classList.add("noSource");
        continue;
      }
      const unique = links.filter(
        (l, i) =>
          links.findIndex(
            (x) =>
              x.title === l.title &&
              x.dataset.old === l.dataset.old &&
              x.dataset.end === l.dataset.end,
          ) === i,
      );
      let cursor = 0;
      el.classList.add("claim");
      el.tabIndex = 0;
      el.title = unique.length > 1 ? "点击循环查看 " + unique.length + " 处证据" : "点击定位证据";
      const enter = () => preview(unique.map((l) => l.dataset.file));
      const leave = () => preview([]);
      const click = (e) => {
        const button = e.target.closest("button");
        if (button) {
          const i = unique.indexOf(button);
          if (i >= 0) cursor = (i + 1) % unique.length;
          return;
        }
        if (
          (!getSelection()?.isCollapsed && el.contains(getSelection()?.anchorNode)) ||
          e.target.closest("summary")
        )
          return;
        unique[cursor].click();
      };
      const key = (e) => {
        if (e.target === el && e.key === "Enter") {
          e.preventDefault();
          unique[cursor].click();
        }
      };
      for (const [name, fn] of Object.entries({
        mouseenter: enter,
        mouseleave: leave,
        click,
        keydown: key,
      })) {
        el.addEventListener(name, fn);
        disposers.push(() => el.removeEventListener(name, fn));
      }
    }
    return () => {
      disposers.forEach((f) => f());
      preview([]);
    };
  }, [body, preview]);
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
        <Diagram.Provider value={diagram}>{body}</Diagram.Provider>
      </div>
    </div>
  );
}
