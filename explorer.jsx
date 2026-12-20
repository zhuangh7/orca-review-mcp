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
  const [tab, T] = useState(result.tab);
  const rows = result.rows || [],
    tabs = [
      ["def", "定义"],
      ["decl", "声明"],
      ["in", "调用者"],
      ["out", "调用了"],
    ];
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
      <small>
        {result.loading
          ? "正在解析远端代码…"
          : result.error || "当前工作树 · C/C++ 语法候选" + (result.partial ? " · 结果不完整" : "")}
      </small>
      {!result.loading && !matches.length && !result.error && (
        <p>未找到直接匹配，宏或间接调用可能无法解析。</p>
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
export function wordAt(e) {
  const el = e.target.closest(".line code");
  if (!el) return;
  const pos = document.caretRangeFromPoint(e.clientX, e.clientY);
  if (!pos || !el.contains(pos.startContainer)) return;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(pos.startContainer, pos.startOffset);
  const i = r.toString().length;
  return (
    (el.textContent.slice(0, i).match(/\w*$/)?.[0] || "") +
    (el.textContent.slice(i).match(/^\w*/)?.[0] || "")
  );
}
