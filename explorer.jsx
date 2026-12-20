import React, { useMemo, useState, useEffect } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Check,
  FileCode2,
  X,
  ArrowLeft,
} from "lucide-react";
export function Explorer({ items, active, query, jump, seen }) {
  const [open, set] = useState({});
  const root = useMemo(() => {
    const root = { children: new Map(), leaves: [] };
    for (const item of items) {
      let node = root,
        path = "";
      const pieces = item.path.split("/");
      for (const name of pieces.slice(0, -1)) {
        path += name + "/";
        if (!node.children.has(name))
          node.children.set(name, { name, path, children: new Map(), leaves: [] });
        node = node.children.get(name);
      }
      node.leaves.push(item);
    }
    return root;
  }, [items]);
  useEffect(() => {
    set((old) => {
      const next = { ...old };
      let path = "";
      for (const part of active?.path.split("/").slice(0, -1) || []) {
        path += part + "/";
        next[path] = true;
      }
      return next;
    });
  }, [active]);
  useEffect(() => {
    document.querySelector(".repo [aria-current=true]")?.scrollIntoView({ block: "nearest" });
  }, [active, open]);
  const leaf = (x) => (
    <button
      className="leaf"
      key={x.path}
      aria-current={x.path === active?.path}
      title={x.path}
      onClick={() => jump(x.i)}
    >
      {seen.includes(x.i) ? <Check className="ok" /> : <FileCode2 />}
      <strong>{x.path.split("/").pop()}</strong>
      {!x.plain && <small className="ok">变更</small>}
    </button>
  );
  const dir = (node, d) => (
    <>
      {[...node.children.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((n) => (
          <div className="dir" key={n.path}>
            <button
              aria-expanded={!!open[n.path]}
              onClick={() => set({ ...open, [n.path]: !open[n.path] })}
            >
              {open[n.path] ? (
                <>
                  <ChevronDown />
                  <FolderOpen />
                </>
              ) : (
                <>
                  <ChevronRight />
                  <Folder />
                </>
              )}
              <strong>{n.name}</strong>
            </button>
            {open[n.path] && <div className={d < 7 ? "indent" : ""}>{dir(n, d + 1)}</div>}
          </div>
        ))}
      {node.leaves
        .slice()
        .sort((a, b) => a.path.localeCompare(b.path))
        .map(leaf)}
    </>
  );
  const results = query
    ? items.filter((x) => x.path.toLowerCase().includes(query.toLowerCase()))
    : [];
  return (
    <nav className="tree repo">
      {query ? (
        <>
          <small>{results.length} 个匹配 · 最多显示 150 项</small>
          {results.slice(0, 150).map((x) => (
            <div key={x.path}>
              {leaf(x)}
              <small className="pathhint" title={x.path}>
                {x.path}
              </small>
            </div>
          ))}
        </>
      ) : (
        dir(root, 0)
      )}
    </nav>
  );
}
export function Relations({ result, move, close, back }) {
  const rows = result.rows || [],
    semantic = result.engine === "clangd";
  const options = [
    ["def", "定义"],
    ["decl", "声明"],
    ["in", "调用者"],
    ["out", "调用了"],
    ["ref", "引用"],
    ["bind", "绑定点"],
    ["indirect", "间接调用"],
    ["possible", "未编译候选"],
  ];
  const tabs = options.filter(
    ([key]) => rows.some((x) => x.kind === key) || ["def", "decl", "in", "out"].includes(key),
  );
  const fallback =
    result.tab === "in" ? ["indirect", "ref", "out", "def"] : ["decl", "bind", "ref"];
  const [tab, T] = useState(
    [result.tab, ...fallback].find((k) => rows.some((x) => x.kind === k)) || result.tab,
  );
  const matches = rows.filter((x) => x.kind === tab);
  return (
    <div className="relations">
      <div className="bar">
        <button onClick={back} title="返回上一位置">
          <ArrowLeft />
        </button>
        <strong>{result.symbol}</strong>
        <span className="grow" />
        <button onClick={close}>
          <X />
        </button>
      </div>
      <div className="tabs">
        {tabs.map(([k, t]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => T(k)}>
            {t} {rows.filter((x) => x.kind === k).length}
          </button>
        ))}
      </div>
      <div className="semantic">
        {result.loading
          ? "正在解析远端代码…"
          : result.error ||
            (semantic ? (
              <>
                <b title={result.version}>clangd · {result.category}</b>　
                {result.compiled ? "编译数据库" : "推断编译参数"}
                {result.indexing ? " · 索引中" : ""}
                {result.diagnostics ? " · " + result.diagnostics + " 项诊断" : ""}
                {result.partial ? " · 结果不完整" : ""}
              </>
            ) : (
              "语法候选 · " + result.reason
            ))}
      </div>
      {result.hover && (
        <details open={result.category === "宏"}>
          <summary>类型与展开</summary>
          <pre>{result.hover}</pre>
        </details>
      )}
      {result.category === "函数指针" && (
        <div className="semantic">
          {tab === "possible"
            ? "未纳入当前编译目标，仅按语法匹配同名字段。"
            : "绑定点表示赋值位置。实际调用目标由运行时决定。"}
        </div>
      )}
      {!result.loading && !matches.length && !result.error && (
        <p>未找到匹配项，间接调用可能无法静态解析。</p>
      )}
      {matches.map((r, i) => (
        <button
          className="hit"
          key={i}
          onClick={() => move(r.file, r.line)}
          title={r.file + ":" + r.line + "\n" + r.snippet}
        >
          <b>{tab === "in" ? r.owner || "调用点" : r.symbol}</b>
          <small>
            {r.file}:{r.line}
          </small>
          <code>{r.snippet}</code>
        </button>
      ))}
    </div>
  );
}
export function pointAt(event) {
  const selection = window.getSelection();
  let range;
  if (event) {
    const el = event.target.closest(".line code");
    if (!el) return null;
    range = document.caretRangeFromPoint(event.clientX, event.clientY);
    if (!range || !el.contains(range.startContainer)) return null;
  } else {
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    range = selection.getRangeAt(0);
  }
  const node = range.startContainer;
  const el = (node.nodeType === 3 ? node.parentElement : node)?.closest(".line code");
  if (!el) return null;
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(node, range.startOffset);
  const text = el.textContent;
  let pos = before.toString().length;
  if (!event) pos += selection.toString().match(/^\s*/)[0].length;
  const prefix = text.slice(0, pos).match(/[a-zA-Z_0-9]*$/)[0];
  const symbol = prefix + text.slice(pos).match(/^[a-zA-Z_0-9]*/)[0];
  if (!/^[a-zA-Z_]\w*$/.test(symbol)) return null;
  return {
    symbol,
    line: Number(el.parentNode.dataset.b) || 0,
    column: pos - prefix.length,
    text: text.replace(/\r$/, ""),
  };
}
