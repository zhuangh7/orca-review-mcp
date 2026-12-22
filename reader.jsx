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
import { highlight, parse } from "./diff";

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
  return (
    <div
      className={"grip " + side}
      role="separator"
      aria-orientation="vertical"
      title="拖动调整宽度 · 双击恢复"
      onDoubleClick={() => document.documentElement.style.removeProperty("--" + side)}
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
        };
      }}
    />
  );
}
const modes = [
  ["all", "全文差异"],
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
const wordChar = /^[\p{L}\p{N}\p{M}_$]+$/u;
function occurrences(rows, q, sensitive, whole) {
  if (!q) return [];
  const boundary = whole ? "[\\p{L}\\p{M}\\p{N}_$]" : "";
  const re = new RegExp(
    (whole ? "(?<!" + boundary + ")" : "") +
      RegExp.escape(q) +
      (whole ? "(?!" + boundary + ")" : ""),
    sensitive ? "gu" : "giu",
  );
  const out = [];
  for (const r of rows)
    for (const m of r.t.matchAll(re))
      out.push({ pos: r.key, start: m.index, end: m.index + m[0].length });
  return out;
}
function textRange(el, start, end) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT),
    range = new Range();
  let offset = 0,
    n;
  while ((n = walker.nextNode())) {
    const limit = offset + n.length;
    if (offset <= start && start < limit) range.setStart(n, start - offset);
    if (end <= limit) {
      range.setEnd(n, end - offset);
      return range;
    }
    offset = limit;
  }
}
function Overview({ code, shown, groups, go, hits, current, word }) {
  const rail = useRef(),
    thumb = useRef(),
    canvas = useRef(),
    drag = useRef(),
    markers = useRef([]);
  const index = useMemo(() => new Map(shown.map((r, i) => [r.key, i])), [shown]);
  useLayoutEffect(() => {
    const box = code.current,
      section = box.firstElementChild,
      bar = rail.current,
      handle = thumb.current;
    const lines = section.children;
    function position() {
      const h = bar.clientHeight,
        total = box.scrollHeight,
        visible = box.clientHeight;
      const size = Math.min(h, Math.max(38, (h * visible) / total));
      handle.style.height = size + "px";
      handle.style.transform =
        "translateY(" + ((h - size) * box.scrollTop) / Math.max(1, total - visible) + "px)";
      handle.hidden = total <= visible;
    }
    function paint() {
      position();
      const h = bar.clientHeight,
        total = box.scrollHeight,
        style = getComputedStyle(bar);
      const layer = canvas.current;
      layer.height = h;
      layer.width = 12;
      const ctx = layer.getContext("2d");
      markers.current = [];
      for (const [i, g] of groups.entries()) {
        const first = lines[index.get(g.start)] || lines[index.get(g.end)];
        const last = lines[index.get(g.end)] || first;
        if (!first) continue;
        const y = Math.min(h - 5, (first.offsetTop * h) / total),
          end = Math.max(y + 5, ((last.offsetTop + last.offsetHeight) * h) / total);
        ctx.fillStyle = style.getPropertyValue(g.plus ? (g.minus ? "--blue" : "--green") : "--red");
        ctx.fillRect(1, Math.floor(y), 7, Math.ceil(end - y));
        markers.current.push({ i, y, end });
      }
      let prev;
      for (const hit of hits) {
        if (prev === hit.pos) continue;
        prev = hit.pos;
        const line = lines[index.get(hit.pos)];
        if (line) {
          ctx.fillStyle = word ? "#7297d8" : "#d78b1b";
          ctx.fillRect(8, Math.min(h - 3, Math.floor((line.offsetTop * h) / total)), 4, 3);
        }
      }
    }
    function highlightVisible() {
      const normal = new Highlight(),
        active = new Highlight();
      if (hits.length) {
        let lo = 0,
          hi = lines.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (lines[mid].offsetTop < box.scrollTop) lo = mid + 1;
          else hi = mid;
        }
        const start = shown[Math.max(0, lo - 1)]?.key ?? 0;
        let a = 0,
          b = hits.length;
        while (a < b) {
          const mid = (a + b) >> 1;
          if (hits[mid].pos < start) a = mid + 1;
          else b = mid;
        }
        for (let j = a; j < hits.length; j++) {
          const hit = hits[j],
            line = lines[index.get(hit.pos)];
          if (!line) continue;
          if (line.offsetTop > box.scrollTop + box.clientHeight) break;
          const range = textRange(line.lastElementChild, hit.start, hit.end);
          if (range) (hit === current ? active : normal).add(range);
        }
      }
      CSS.highlights.set(word ? "symbol" : "matches", normal);
      CSS.highlights.set("active-match", active);
    }
    const refresh = () => {
      paint();
      highlightVisible();
    };
    const onScroll = () => {
      position();
      if (hits.length) highlightVisible();
    };
    const observer = new ResizeObserver(refresh);
    observer.observe(section);
    observer.observe(box);
    const theme = new MutationObserver(paint);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    box.addEventListener("scroll", onScroll);
    refresh();
    return () => {
      observer.disconnect();
      theme.disconnect();
      box.removeEventListener("scroll", onScroll);
      for (const name of ["symbol", "matches", "active-match"]) CSS.highlights.delete(name);
    };
  }, [shown, groups, hits, current, word]);
  function marker(e) {
    const y = e.clientY - rail.current.getBoundingClientRect().top;
    return markers.current.find((m) => y >= m.y - 1 && y <= m.end + 1);
  }
  function slide(e) {
    const box = code.current,
      bar = rail.current;
    const y = e.clientY - bar.getBoundingClientRect().top - drag.current;
    box.scrollTop =
      (y / Math.max(1, bar.clientHeight - thumb.current.offsetHeight)) *
      (box.scrollHeight - box.clientHeight);
  }
  return (
    <div
      className="overview"
      ref={rail}
      onWheel={(e) => {
        code.current.scrollTop += e.deltaY;
      }}
    >
      <canvas
        ref={canvas}
        onPointerMove={(e) => {
          const m = marker(e),
            g = groups[m?.i];
          e.currentTarget.title = g
            ? "变更 " + (m.i + 1) + "  +" + g.plus + " −" + g.minus
            : "点击定位";
        }}
        onClick={(e) => {
          const m = marker(e);
          if (m) go(m.i);
          else {
            drag.current = thumb.current.offsetHeight / 2;
            slide(e);
            drag.current = null;
          }
        }}
      />
      <div
        className="scrollTrack"
        title="拖动浏览 · 点击定位"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current =
            e.target === thumb.current
              ? e.clientY - thumb.current.getBoundingClientRect().top
              : thumb.current.offsetHeight / 2;
          slide(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) slide(e);
        }}
        onLostPointerCapture={() => (drag.current = null)}
      >
        <div ref={thumb} />
      </div>
    </div>
  );
}

const Row = React.memo(function Row({ r }) {
  return (
    <div
      data-pos={r.key}
      data-a={r.a}
      data-b={r.b}
      className={"line " + (r.sign === "+" ? "insert" : r.sign === "-" ? "delete" : "")}
    >
      <i>{r.a}</i>
      <i>{r.b}</i>
      <i>{r.sign}</i>
      <code>{highlight(r.t)}</code>
    </div>
  );
});
export function Reader({
  f,
  doc,
  idx,
  total,
  code,
  jump,
  onMenu,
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
  const { rows, groups } = useMemo(() => build(f, doc), [f, doc]);
  const [view, V] = useState("all"),
    [extra, E] = useState({}),
    [at, A] = useState(0),
    [find, F] = useState(""),
    [query, Q] = useState(""),
    [match, M] = useState(0),
    [copied, C] = useState(false);
  const field = useRef(),
    pending = useRef(),
    loaded = useRef(false),
    frame = useRef(),
    cursor = useRef(0);
  const compact = view === "compact",
    single = view === "new" || view === "old";
  const shown = useMemo(() => {
    if (!compact)
      return single
        ? rows
            .filter((r) => (view === "old" ? r.a : r.b))
            .map((r) => (view === "old" ? { ...r, b: null } : { ...r, a: null }))
        : rows;
    const out = [];
    let n = 0;
    function gap(end) {
      if (end <= n) return;
      const from = n,
        more = extra[from] || [0, 0];
      const lo = Math.min(end, from + more[0]),
        hi = Math.max(lo, end - more[1]);
      for (; n < lo; n++) out.push(rows[n]);
      if (hi > lo) out.push({ gap: true, from, lo, hi, more });
      for (n = hi; n < end; n++) out.push(rows[n]);
    }
    for (const g of groups) {
      gap(g.start - 6);
      for (; n <= Math.min(rows.length - 1, g.end + 6); n++) out.push(rows[n]);
    }
    gap(rows.length);
    return out;
  }, [rows, view, extra]);
  const [symbol, SymbolText] = useState(""),
    [sensitive, Case] = useState(false),
    [whole, Whole] = useState(false);
  const source = single ? shown : rows;
  const hits = useMemo(
    () =>
      occurrences(
        source,
        find === "search" ? query : find ? "" : symbol,
        !find || sensitive,
        !find || whole,
      ),
    [source, find, query, symbol, sensitive, whole],
  );
  const previousHits = useRef();
  const active = find === "search" ? hits[match] : null;
  function selected() {
    const sel = getSelection();
    if (!code.current?.contains(sel.anchorNode) || !code.current.contains(sel.focusNode)) return "";
    const t = sel.toString().trim();
    return t.length <= 512 && !/[\r\n]/.test(t) ? t : "";
  }
  function closeFind() {
    F("");
    SymbolText("");
    code.current?.focus({ preventScroll: true });
  }
  function doubleClick(e) {
    if (e.ctrlKey || e.metaKey || !e.target.closest("code")) return;
    const text = selected();
    if (!text || !wordChar.test(text)) return;
    F("");
    SymbolText(text);
  }
  function scroll(pos, block = "center") {
    const box = code.current;
    if (!box) return;
    let line = box.querySelector('[data-pos="' + pos + '"]');
    if (!line && view !== "all") {
      pending.current = pos;
      V("all");
      return;
    }
    if (!line) return;
    line.scrollIntoView({ block, inline: "nearest" });
    line.animate(
      [
        { boxShadow: "inset 4px 0 #4389ff", backgroundColor: "#548cff45" },
        { boxShadow: "inset 4px 0 transparent" },
      ],
      { duration: 1200 },
    );
  }
  function go(n) {
    if (!groups.length) return;
    const i = (n + groups.length) % groups.length;
    scroll(groups[i].start);
    A(i);
  }
  useLayoutEffect(() => {
    if (!rows.length) return;
    if (pending.current != null) {
      const pos = pending.current;
      pending.current = null;
      scroll(pos);
      return;
    }
    if (!loaded.current) {
      loaded.current = true;
      const prev = positions.current[idx];
      if (prev != null) code.current.scrollTop = prev;
      else if (groups.length) scroll(groups[0].start);
    }
  }, [shown]);
  useLayoutEffect(() => {
    if (!doc || target?.i !== idx) return;
    const r = target.old
      ? rows.find((x) => x.a === target.line)
      : rows.find((x) => x.b === target.line) || rows.find((x) => x.a === target.line);
    if (r) scroll(r.key);
    Miss(!r);
    Target(null);
  }, [doc, target, rows]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const showFind = (k) => {
    const text = selected() || symbol;
    const row = getSelection()?.anchorNode?.parentElement?.closest(".line");
    if (text && row && code.current.contains(row)) cursor.current = Number(row.dataset.pos);
    F(k);
    Q(k === "search" ? text || (find === "line" ? "" : query) : "");
    SymbolText("");
    M(0);
    setTimeout(() => {
      field.current?.focus();
      field.current?.select();
    }, 0);
  };
  function seek(i) {
    if (find === "line") {
      const r = rows.find((r) => r[view === "old" ? "a" : "b"] === +query);
      if (r) {
        scroll(r.key);
        F("");
        code.current.focus({ preventScroll: true });
      } else field.current?.select();
    } else if (hits.length) {
      const m = (i + hits.length) % hits.length;
      M(m);
      scroll(hits[m].pos);
    }
  }
  useLayoutEffect(() => {
    if (find !== "search" || !hits.length) return;
    const first = hits.findIndex((h) => h.pos >= cursor.current);
    const index = Math.max(0, first);
    previousHits.current = { hits, index };
    M(index);
    scroll(hits[index].pos);
  }, [hits]);
  useLayoutEffect(() => {
    if (!active) return;
    if (previousHits.current?.hits === hits) {
      if (match !== previousHits.current.index) return;
      previousHits.current = null;
    }
    const box = code.current,
      el = box.querySelector('[data-pos="' + active.pos + '"] code');
    if (!el) return;
    const rect = textRange(el, active.start, active.end)?.getBoundingClientRect(),
      bounds = box.getBoundingClientRect();
    if (!rect) return;
    if (rect.left < bounds.left || rect.right > bounds.right)
      box.scrollLeft += rect.left - bounds.left - bounds.width / 3;
    if (rect.top < bounds.top + 54 || rect.bottom > bounds.bottom)
      box.scrollTop += rect.top - bounds.top - bounds.height / 2;
  }, [active, shown]);
  useEffect(() => {
    const key = (e) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        ["f", "g"].includes(e.key.toLowerCase()) &&
        !e.target.closest(".ai")
      ) {
        e.preventDefault();
        showFind(e.key.toLowerCase() === "f" ? "search" : "line");
      }
      if (e.key === "Escape" && (find || symbol) && !e.target.closest(".ai")) closeFind();
      if (e.key === "F3" && !e.target.closest(".ai")) {
        e.preventDefault();
        if (find === "search") seek(match + (e.shiftKey ? -1 : 1));
        else showFind("search");
      }
      if (e.key === "F7") {
        e.preventDefault();
        go(at + (e.shiftKey ? -1 : 1));
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  function track() {
    const box = code.current;
    if (!box) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!box.isConnected) return;
      const rect = box.getBoundingClientRect();
      const el = document
        .elementFromPoint(rect.left + 18, rect.top + Math.min(rect.height * 0.5, rect.height - 1))
        ?.closest("[data-pos]");
      if (el) {
        cursor.current = Number(el.dataset.pos);
        const i = groups.findLastIndex((g) => g.start <= cursor.current);
        A(Math.max(0, i));
      }
    });
  }
  const switchAnchor = useRef();
  function changeView(v) {
    if (v === view) return;
    const box = code.current,
      rect = box.getBoundingClientRect();
    const center = document
      .elementFromPoint(rect.left + 18, rect.top + rect.height / 2)
      ?.closest("[data-pos]");
    switchAnchor.current = center ? Number(center.dataset.pos) : cursor.current;
    V(v);
    E({});
  }
  useLayoutEffect(() => {
    const p = switchAnchor.current;
    if (p == null) return;
    switchAnchor.current = null;
    const box = code.current;
    const line =
      box.querySelector('[data-pos="' + p + '"]') ||
      box.querySelector('[data-pos="' + groups[at]?.start + '"]') ||
      Array.from(box.querySelectorAll("[data-pos]")).find((n) => +n.dataset.pos >= p) ||
      box.querySelector(".line:last-child");
    line?.scrollIntoView({ block: "center" });
  }, [view]);
  const body = useMemo(
    () => (
      <section>
        {shown.map((r) =>
          r.gap ? (
            <div className="gap" key={"gap" + r.from}>
              {r.lo > 0 && (
                <button onClick={() => E({ ...extra, [r.from]: [r.more[0] + 30, r.more[1]] })}>
                  ↓ 向下 30 行
                </button>
              )}
              <button onClick={() => E({ ...extra, [r.from]: [Infinity, 0] })}>
                展开 {r.hi - r.lo} 行
              </button>
              {r.hi < rows.length && (
                <button
                  onClick={(e) => {
                    const box = code.current,
                      y =
                        e.currentTarget.parentNode.nextElementSibling?.getBoundingClientRect().top,
                      anchor = e.currentTarget.parentNode.nextElementSibling;
                    E({ ...extra, [r.from]: [r.more[0], r.more[1] + 30] });
                    requestAnimationFrame(() => {
                      if (anchor?.isConnected)
                        box.scrollTop += anchor.getBoundingClientRect().top - y;
                    });
                  }}
                >
                  ↑ 向上 30 行
                </button>
              )}
            </div>
          ) : (
            <Row key={r.key} r={r} />
          ),
        )}
      </section>
    ),
    [shown, extra, code],
  );
  const name = f?.path.split("/").pop(),
    dirs = f?.path.split("/").slice(0, -1) || [];
  const count = useMemo(() => {
    const txt = (view === "old" ? doc?.before : doc?.after) || "";
    return txt ? txt.split("\n").length - Number(txt.endsWith("\n")) : 0;
  }, [doc, view]);
  return (
    <article>
      <div className="bar crumb">
        <button title="文件树" aria-pressed={left} onClick={() => Left(!left)}>
          <PanelLeft />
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
            Left(!left && !right);
            Right(!left && !right);
          }}
        >
          {left || right ? <Maximize2 /> : <Minimize2 />}
        </button>
        <button title="AI 对话" aria-pressed={right} onClick={() => Right(!right)}>
          <PanelRight />
        </button>
      </div>
      <div className="bar controls">
        {f?.plain ? (
          <small>未修改 · 实时工作树</small>
        ) : (
          <div className="modes">
            {modes.map(([k, label]) => (
              <button key={k} aria-pressed={view === k} onClick={() => changeView(k)}>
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
        {find && (
          <div
            className="findWidget"
            role="search"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                closeFind();
              }
            }}
          >
            <div className="findBox">
              <input
                ref={field}
                placeholder={find === "line" ? "输入行号" : "查找"}
                aria-label={find === "line" ? "跳转到行" : "查找"}
                value={query}
                onChange={(e) => Q(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    seek(match + (e.shiftKey ? -1 : 1));
                  }
                }}
              />
              {find === "search" && (
                <>
                  <button
                    title="区分大小写"
                    aria-pressed={sensitive}
                    onClick={() => Case(!sensitive)}
                  >
                    Aa
                  </button>
                  <button title="全字匹配" aria-pressed={whole} onClick={() => Whole(!whole)}>
                    <u>ab</u>
                  </button>
                </>
              )}
            </div>
            {find === "search" ? (
              <>
                <small aria-live="polite">
                  {hits.length ? match + 1 + " / " + hits.length : query ? "无结果" : "查找"}
                </small>
                <button
                  disabled={!hits.length}
                  title="上一个 Shift+Enter"
                  onClick={() => seek(match - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  disabled={!hits.length}
                  title="下一个 Enter"
                  onClick={() => seek(match + 1)}
                >
                  <ArrowDown />
                </button>
              </>
            ) : (
              <small>
                {query && !rows.some((r) => r[view === "old" ? "a" : "b"] === +query)
                  ? "没有此行"
                  : "跳转到行"}
              </small>
            )}
            <button title="关闭 Esc" onClick={closeFind}>
              <X />
            </button>
          </div>
        )}
        <div
          className={"code " + (wrap ? "wrap" : "") + " " + (f?.plain ? "new" : view)}
          ref={code}
          tabIndex={0}
          onDoubleClick={doubleClick}
          onMouseDown={(e) => {
            if (e.detail === 1 && e.button === 0) SymbolText("");
          }}
          onContextMenu={onMenu}
          onScroll={track}
        >
          {rows.length ? body : children}
        </div>
        {!!rows.length && (
          <Overview {...{ code, shown, groups, go, hits, current: active, word: !!symbol }} />
        )}
      </div>
      <div className="foot">
        <button onClick={() => showFind("line")} title="跳转到行 Ctrl+G">
          {count ? count + " 行 · 跳转" : ""}
        </button>
        {symbol && <small>{hits.length} 处同名</small>}
        {bottom}
        <span className="grow" />
        按住空格提问　·　定义 Ctrl+点击　·　引用 Ctrl+L
      </div>
    </article>
  );
}
