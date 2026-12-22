import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Folder,
  FolderOpen,
  FileCode2,
  Check,
  Search,
  PanelLeft,
  PanelRight,
  WrapText,
  Copy,
  X,
  ArrowUp,
  ArrowDown,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { MonacoSurface } from "./monaco";
import { parse } from "./diff";

export function Tree({ files, active, seen, jump, query }) {
  const [closed, set] = useState({});
  const root = { dirs: {}, items: [] };
  for (const f of files) {
    let node = root,
      path = "";
    const parts = f.path.split("/");
    for (const part of parts.slice(0, -1)) {
      path += part + "/";
      node = node.dirs["/" + part] ??= { path, part, dirs: {}, items: [], count: 0 };
      node.count++;
    }
    node.items.push(f);
  }
  useEffect(() => {
    set((old) =>
      Object.fromEntries(Object.entries(old).filter(([p]) => !active?.path.startsWith(p))),
    );
  }, [active]);
  useLayoutEffect(() => {
    document.querySelector(".tree [aria-current=true]")?.scrollIntoView({ block: "nearest" });
  }, [active, closed]);
  function render(node, depth) {
    return (
      <>
        {Object.values(node.dirs).map((dir) => {
          const open = query || !closed[dir.path];
          return (
            <div key={dir.path} className="dir">
              <button
                aria-expanded={!!open}
                title={dir.path}
                onClick={() => set({ ...closed, [dir.path]: open })}
              >
                {open ? <ChevronDown /> : <ChevronRight />}
                {open ? <FolderOpen /> : <Folder />}
                <strong>{dir.part}</strong>
                <small>{dir.count}</small>
              </button>
              {open && <div className={depth < 6 ? "indent" : ""}>{render(dir, depth + 1)}</div>}
            </div>
          );
        })}
        {node.items.map((x) => (
          <button
            key={x.i}
            className="leaf"
            data-source-path={x.path}
            title={x.path + "   +" + (x.added || 0) + "  −" + (x.removed || 0)}
            aria-current={active?.path === x.path}
            onClick={() => jump(x.i)}
          >
            {seen.includes(x.i) ? <Check className="ok" /> : <FileCode2 />}
            <strong>{x.path.split("/").pop()}</strong>
            <span className="numbers">
              <b>+{x.added || 0}</b>
              <em>−{x.removed || 0}</em>
            </span>
          </button>
        ))}
      </>
    );
  }
  return (
    <nav className="tree">
      {render(root, 0)}
      {!files.length && query && <p>没有匹配的文件</p>}
    </nav>
  );
}
export function Grip({ side }) {
  useLayoutEffect(() => {
    const saved = localStorage.getItem("review-" + side);
    if (saved) document.documentElement.style.setProperty("--" + side, saved);
  }, [side]);
  return (
    <div
      className={"grip " + side}
      role="separator"
      aria-orientation="vertical"
      title="拖动调整宽度 · 双击恢复"
      onDoubleClick={() => {
        document.documentElement.style.removeProperty("--" + side);
        localStorage.removeItem("review-" + side);
      }}
      onPointerDown={(e) => {
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const start = e.clientX,
          w = (side === "left" ? el.previousElementSibling : el.nextElementSibling).offsetWidth;
        el.onpointermove = (m) =>
          document.documentElement.style.setProperty(
            "--" + side,
            w + (m.clientX - start) * (side === "left" ? 1 : -1) + "px",
          );
        el.onlostpointercapture = () => {
          el.onpointermove = null;
          localStorage.setItem(
            "review-" + side,
            document.documentElement.style.getPropertyValue("--" + side),
          );
        };
      }}
    />
  );
}
const modes = [
  ["all", "全文差异"],
  ["split", "双栏"],
  ["compact", "仅变更"],
  ["new", "修改后"],
  ["old", "修改前"],
];
function build(f, d) {
  if (d?.plain) {
    const lines = d.after.split(/\r?\n/);
    if (!lines.at(-1)) lines.pop();
    return {
      rows: lines.map((t, key) => ({ t, key, b: key + 1, a: null, sign: " " })),
      groups: [],
    };
  }
  const rows = parse(f, d, Number.MAX_SAFE_INTEGER)
    .flatMap((h) => h.lines)
    .filter((l) => l.a || l.b);
  let active = false,
    groups = [];
  rows.forEach((r, i) => {
    r.key = i;
    if (r.sign === "+" || r.sign === "-") {
      if (!active) groups.push({ start: i, end: i, plus: 0, minus: 0 });
      active = true;
      const g = groups.at(-1);
      g.end = i;
      g[r.sign === "+" ? "plus" : "minus"]++;
      r.group = groups.length - 1;
    } else active = false;
  });
  return { rows, groups };
}
export function Reader({
  f,
  doc,
  idx,
  total,
  code,
  jump,
  onMenu,
  onSelection,
  inspect,
  mark,
  seen,
  wrap,
  Wrap,
  left,
  Left,
  right,
  Right,
  children,
  target,
  Target,
  Miss,
  positions,
  top,
  bottom,
}) {
  const { rows, groups } = useMemo(() => build(f, doc), [f?.path, doc]);
  const [view, V] = useState("all"),
    [at, A] = useState(0),
    [copied, C] = useState(false),
    [line, L] = useState(null);
  const initial = useRef(positions.current[idx]),
    events = useRef(),
    pending = useRef(),
    field = useRef();
  events.current = { at: A, inspect, menu: onMenu, selection: onSelection };
  function go(i) {
    if (!groups.length) return;
    if (!code.current?.go(i)) {
      pending.current = { group: i };
      V("all");
    }
  }
  function ready() {
    const t = pending.current;
    pending.current = null;
    if (t?.group != null) code.current.go(t.group);
    else if (t) Miss(!code.current.reveal(t));
  }
  useLayoutEffect(() => {
    if (!doc || target?.i !== idx) return;
    if (!code.current) {
      Miss(true);
      Target(null);
      return;
    }
    if (!code.current.reveal(target)) {
      if (view === "old" || view === "new") {
        pending.current = target;
        V("all");
      } else Miss(true);
    } else Miss(false);
    Target(null);
  }, [doc, target, rows]);
  function showFind(k) {
    if (k === "line") {
      L("");
      setTimeout(() => field.current?.focus(), 0);
    } else {
      L(null);
      code.current?.find();
    }
  }
  useEffect(() => {
    function key(e) {
      if (!code.current || e.target.closest(".ai")) return;
      if ((e.ctrlKey || e.metaKey) && ["f", "g"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        e.stopPropagation();
        showFind(e.key.toLowerCase() === "f" ? "search" : "line");
      }
      if (e.key === "F7") {
        e.preventDefault();
        e.stopPropagation();
        go(at + (e.shiftKey ? -1 : 1));
      }
    }
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  });
  const name = f?.path.split("/").pop(),
    dirs = f?.path.split("/").slice(0, -1) || [];
  const count = useMemo(() => {
    const txt = (view === "old" ? doc?.before : doc?.after) || "";
    return txt ? txt.split("\n").length - Number(txt.endsWith("\n")) : 0;
  }, [doc, view]);
  return (
    <article>
      <div className="bar crumb">
        <button
          title="文件树"
          aria-pressed={left}
          onClick={() => {
            Left(!left);
          }}
        >
          <PanelLeft />
          文件
        </button>
        <button disabled={!idx || f?.plain} title="上一文件 K" onClick={() => jump(idx - 1)}>
          <ChevronUp />
        </button>
        <small>{f?.plain ? "仓库" : (f ? idx + 1 : 0) + " / " + total}</small>
        <button disabled={idx + 1 >= total} title="下一文件 J" onClick={() => jump(idx + 1)}>
          <ChevronDown />
        </button>
        <div
          className="path"
          ref={(n) => {
            if (n && n.dataset.path !== f?.path) {
              n.dataset.path = f?.path;
              n.scrollLeft = n.scrollWidth;
            }
          }}
          title={f?.path}
        >
          {dirs.map((dir, i) => (
            <React.Fragment key={i}>
              {dir}
              <ChevronRight />
            </React.Fragment>
          ))}
          <b>{name}</b>
        </div>
        <button
          title="复制完整相对路径"
          disabled={!f}
          onClick={() => {
            navigator.clipboard.writeText(f.path);
            C(true);
            setTimeout(() => C(false), 1200);
          }}
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          title="专注阅读"
          onClick={() => {
            Right(false);
            Left(!left && !right);
          }}
        >
          {left || right ? <Maximize2 /> : <Minimize2 />}
        </button>
        <button title="AI 对话" aria-pressed={right} onClick={() => Right(!right)}>
          <PanelRight />
          AI
        </button>
      </div>
      <div className="bar controls">
        {f?.plain ? (
          <small>未修改 · 实时工作树</small>
        ) : (
          <div className="modes">
            {modes.map(([k, label]) => (
              <button key={k} aria-pressed={view === k} onClick={() => V(k)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <span className="grow" />
        <button title="搜索全文 Ctrl+F" onClick={() => showFind("search")}>
          <Search />
        </button>
        <button title="自动换行" aria-pressed={wrap} onClick={() => Wrap(!wrap)}>
          <WrapText />
        </button>
        {!f?.plain && (
          <>
            <button
              title="上一处变更 Shift+F7"
              disabled={!groups.length}
              onClick={() => go(at - 1)}
            >
              <ArrowUp />
            </button>
            <button className="counter" title="回到当前变更" onClick={() => go(at)}>
              {groups.length ? at + 1 : 0} / {groups.length} 处
            </button>
            <button title="下一处变更 F7" disabled={!groups.length} onClick={() => go(at + 1)}>
              <ArrowDown />
            </button>
            <button className="mark" disabled={!rows.length} onClick={mark} aria-pressed={seen}>
              <Check />
              {seen ? "已阅" : "标记已阅"}
            </button>
          </>
        )}
      </div>
      {top}
      <div className="reading">
        {line !== null && (
          <div className="goLine">
            <input
              type="text"
              inputMode="numeric"
              placeholder="输入源码行号"
              value={line}
              ref={field}
              onChange={(e) => L(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !code.current?.reveal({ line: Number(line), old: view === "old" })
                ) {
                  field.current.select();
                  return;
                }
                if (e.key === "Escape" || e.key === "Enter") {
                  L(null);
                  code.current?.focus();
                }
              }}
            />
            <button title="关闭" onClick={() => L(null)}>
              <X />
            </button>
          </div>
        )}
        {rows.length ? (
          <MonacoSurface {...{ code, f, doc, rows, groups, view, wrap, events, initial, ready }} />
        ) : (
          children
        )}
      </div>
      <div className="foot">
        <button onClick={() => showFind("line")} title="跳转到行 Ctrl+G">
          {count ? count + " 行 · 跳转" : ""}
        </button>
        {bottom}
        <span className="grow" />
        按住空格提问　·　定义 Ctrl+点击　·　引用 Ctrl+L
      </div>
    </article>
  );
}
