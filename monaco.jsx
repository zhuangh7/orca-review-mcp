import React, { useLayoutEffect, useRef, useState } from "react";
import * as monaco from "monaco-editor/esm/vs/editor/edcore.main.js";
import { formatSelectionReference } from "../src/renderer/src/components/editor/contextual-copy/selection-copy";

globalThis.MonacoEnvironment = {
  getWorker: () => new Worker(new URL("editor.worker.js", document.baseURI)),
};
const theme = () =>
  monaco.editor.setTheme(document.documentElement.classList.contains("dark") ? "vs-dark" : "vs");
const sideOf = (r) => (r?.b ? "new" : "old");
const rowPoint = (r) => r && { line: r.b || r.a, old: !r.b };
const lane = monaco.editor.OverviewRulerLane.Full;

// The unified view uses one Monaco model. Every model line maps back to the
// source revision before it leaves the editor, including mixed selections.
export function selectionParts(model, range, map, file) {
  if (!range || range.isEmpty()) return [];
  const parts = [];
  for (let i = range.startLineNumber; i <= range.endLineNumber; i++) {
    const r = map[i - 1];
    if (!r || (i === range.endLineNumber && range.endColumn === 1)) continue;
    const side = sideOf(r),
      n = r.b || r.a,
      prev = parts.at(-1);
    const start = i === range.startLineNumber ? range.startColumn : 1;
    const end = i === range.endLineNumber ? range.endColumn : model.getLineMaxColumn(i);
    const text = model.getLineContent(i).slice(start - 1, end - 1);
    if (prev && prev.side === side && prev.end + 1 === n) {
      prev.end = n;
      prev.endColumn = end;
      prev.text += "\n" + text;
    } else parts.push({ side, start: n, end: n, startColumn: start, endColumn: end, text });
  }
  if (!parts.some((p) => p.text.trim())) return [];
  return parts.map((p) => {
    const path = p.side === "old" ? file.oldPath || file.path : file.path;
    return {
      ...p,
      file: path,
      ref:
        (p.side === "old" ? "[Diff: original]\n" : "") +
        formatSelectionReference({
          relativePath: path,
          language: path.split(".").pop(),
          selectedText: p.text,
          selection: {
            startLineNumber: p.start,
            endLineNumber: p.end,
            startColumn: p.startColumn,
            endColumn: p.endColumn,
          },
        }),
    };
  });
}

function attach({ container, f, doc, rows, groups, view, events, wrap }) {
  const split = view === "split" || view === "compact";
  const unified = view === "all" && !f.plain;
  const models = [],
    subs = [],
    panes = [];
  const create = (text, side) => {
    const uri = monaco.Uri.from({ scheme: "review", authority: side, path: "/" + f.path });
    const language = /\.(cu|cuh)$/i.test(f.path) ? "cpp" : undefined;
    const model = monaco.editor.createModel(text, language, uri);
    models.push(model);
    return model;
  };
  theme();
  const observer = new MutationObserver(theme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const options = {
    automaticLayout: false,
    editContext: false,
    readOnly: true,
    domReadOnly: true,
    readOnlyMessage: { value: "审查模式 · 只读" },
    contextmenu: false,
    links: false,
    dragAndDrop: false,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    renderWhitespace: "selection",
    fontSize: 14,
    lineHeight: 23,
    fontFamily: 'Consolas, "Microsoft YaHei UI", monospace',
    padding: { top: 8, bottom: 20 },
    scrollbar: {
      verticalScrollbarSize: 18,
      horizontalScrollbarSize: 13,
      verticalSliderSize: 16,
      scrollByPage: false,
      useShadows: false,
    },
    wordWrap: wrap ? "on" : "off",
    wrappingIndent: "indent",
    lineNumbersMinChars: split ? 4 : 5,
    selectionHighlight: true,
    occurrencesHighlight: "singleFile",
    matchBrackets: "always",
    guides: { indentation: true, bracketPairs: "active" },
    bracketPairColorization: { enabled: true },
    find: { seedSearchStringFromSelection: "selection", addExtraSpaceOnTop: true },
    stickyScroll: { enabled: true, maxLineCount: 3 },
    folding: true,
    showFoldingControls: "mouseover",
    unicodeHighlight: { ambiguousCharacters: false },
    ariaLabel: "Review " + f.path,
    renderLineHighlight: "all",
    renderLineHighlightOnlyWhenFocus: true,
    showUnused: false,
  };
  let root,
    active,
    manual,
    requested,
    disposed = false,
    highlight,
    timer;
  const selectRows = (old) =>
    rows.filter((r) => (old ? r.a : r.b)).map((r) => (old ? { ...r, b: null } : r));
  function add(ed, map, old) {
    const pane = { ed, map, old };
    panes.push(pane);
    if (!old || !active) active = pane;
    return pane;
  }
  if (split) {
    root = monaco.editor.createDiffEditor(container, {
      ...options,
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: false,
      originalEditable: false,
      renderMarginRevertIcon: false,
      renderGutterMenu: false,
      enableSplitViewResizing: true,
      ignoreTrimWhitespace: false,
      diffWordWrap: wrap ? "on" : "off",
      hideUnchangedRegions: {
        enabled: view === "compact",
        contextLineCount: 5,
        minimumLineCount: 12,
        revealLineCount: 30,
      },
    });
    root.setModel({ original: create(doc.before, "old"), modified: create(doc.after, "new") });
    add(root.getOriginalEditor(), selectRows(true), true);
    add(root.getModifiedEditor(), selectRows(false), false);
  } else {
    const old = view === "old",
      map = unified ? rows : selectRows(old);
    const model = create(
      unified ? rows.map((r) => r.t.replace(/\r$/, "")).join("\n") : old ? doc.before : doc.after,
      view,
    );
    root = monaco.editor.create(container, {
      ...options,
      model,
      ...(unified
        ? {
            lineNumbers: (n) => {
              const r = map[n - 1];
              return r
                ? (r.a || "").toString().padStart(5, "\u00a0") +
                    "\u00a0" +
                    (r.b || "").toString().padStart(5, "\u00a0")
                : "";
            },
            lineNumbersMinChars: 12,
            lineDecorationsWidth: 18,
          }
        : {}),
    });
    add(root, map, old);
    const marks = [];
    for (const [i, r] of map.entries()) {
      if (r.sign !== "+" && r.sign !== "-") continue;
      const plus = r.sign === "+";
      marks.push({
        range: new monaco.Range(i + 1, 1, i + 1, 1),
        options: {
          isWholeLine: true,
          className: unified ? (plus ? "reviewAdd" : "reviewRemove") : undefined,
          linesDecorationsClassName: plus ? "reviewPlus" : "reviewMinus",
          overviewRuler: { color: plus ? "#189569" : "#df5353", position: lane },
        },
      });
    }
    root.createDecorationsCollection(marks);
  }
  function locate(point) {
    if (!point?.line) return;
    const pane = split ? panes[point.old ? 0 : 1] : active;
    const i = pane.map.findIndex((r) => (point.old ? r.a : r.b) === point.line);
    if (i < 0) return;
    return { pane, num: i + 1 };
  }
  function reveal(point, select = true) {
    const target = locate(point);
    if (!target) return false;
    clearTimeout(settle);
    if (select) {
      clearTimeout(clickTimer);
      clearHunk();
      events.current.selection([]);
    }
    requested = point;
    const { pane, num } = target;
    active = pane;
    if (select) {
      pane.ed.setPosition({ lineNumber: num, column: 1 });
      manual = { line: point.line, old: point.old };
    }
    if (point.link) pane.ed.focus();
    root.layout({ width: container.clientWidth, height: container.clientHeight });
    pane.ed.revealLineInCenter(num, monaco.editor.ScrollType.Immediate);
    pane.ed.render(true);
    highlight?.clear();
    clearTimeout(timer);
    if (point.link) {
      const end = locate({ old: point.old, line: point.link.end })?.num || num;
      const marks = [];
      for (let n = num; n <= Math.min(num + 240, end); n++) {
        const row = pane.map[n - 1];
        if (!(point.old ? row.a : row.b)) continue;
        marks.push({
          range: new monaco.Range(n, 1, n, 1),
          options: {
            isWholeLine: true,
            className: "evidenceLine",
            overviewRuler: { color: "#357fff", position: lane },
          },
        });
      }
      highlight = pane.ed.createDecorationsCollection(marks);
      const capacity = Math.floor(pane.ed.getLayoutInfo().height / 23) - 4;
      if (end > num && end - num < capacity)
        pane.ed.revealRangeInCenter(
          new monaco.Range(num, 1, end, 1),
          monaco.editor.ScrollType.Immediate,
        );
      pane.ed.render(true);
      timer = setTimeout(() => {
        if (!disposed)
          document.dispatchEvent(
            new CustomEvent("evidence-reveal", {
              detail: { ...point.link, line: point.line, old: point.old },
            }),
          );
      }, 160);
    }
    return true;
  }
  function center(pane = active) {
    const { ed, map } = pane,
      visible = ed.getVisibleRanges();
    const rect = ed.getDomNode().getBoundingClientRect();
    const pos = ed.getTargetAtClientPoint(
      rect.left + Math.min(100, rect.width / 2),
      rect.top + rect.height / 2,
    )?.position;
    const range = visible[Math.floor(visible.length / 2)];
    const mid = range ? Math.round((range.startLineNumber + range.endLineNumber) / 2) : 1;
    return map[(pos?.lineNumber || mid) - 1];
  }
  function position(point) {
    const t = locate(point);
    if (!t) return;
    const { ed } = t.pane;
    const xy = ed.getScrolledVisiblePosition({ lineNumber: t.num, column: 1 });
    const rect = ed.getDomNode().getBoundingClientRect();
    if (
      !xy ||
      xy.top < 0 ||
      xy.top >= rect.height ||
      !ed.getVisibleRanges().some((r) => r.startLineNumber <= t.num && t.num <= r.endLineNumber)
    )
      return;
    return { ...point, right: rect.right - 17, top: rect.top + xy.top + xy.height / 2 };
  }
  function pointAt(pos = active.ed.getPosition()) {
    if (!pos) return;
    const m = active.ed.getModel(),
      word = m.getWordAtPosition(pos),
      r = active.map[pos.lineNumber - 1];
    if (!r || !word) return;
    return {
      symbol: word.word,
      column: word.startColumn - 1,
      line: r.b || 0,
      text: m.getLineContent(pos.lineNumber),
    };
  }
  function quote() {
    if (whole?.length) return whole;
    const { ed, map } = active;
    const parts = ed.getSelections()?.flatMap((s) => selectionParts(ed.getModel(), s, map, f));
    return parts?.length ? parts : undefined;
  }
  function go(i) {
    if (!groups.length) return false;
    const g = groups[(i + groups.length) % groups.length];
    const row =
      rows.slice(g.start, g.end + 1).find((r) => (active.old ? r.a : r.b)) || rows[g.start];
    return reveal(rowPoint(row));
  }
  // Keep the actual selection in view while the sidebars change the wrap width.
  let width = container.clientWidth,
    height = container.clientHeight,
    settle;
  const resize = new ResizeObserver(() => {
    if (disposed || (width === container.clientWidth && height === container.clientHeight)) return;
    width = container.clientWidth;
    height = container.clientHeight;
    const pane = active,
      ed = pane.ed,
      ranges = ed.getVisibleRanges(),
      cursor = ed.getPosition()?.lineNumber;
    const middle = ranges[Math.floor(ranges.length / 2)];
    const line = ranges.some((r) => r.startLineNumber <= cursor && cursor <= r.endLineNumber)
      ? cursor
      : middle && Math.round((middle.startLineNumber + middle.endLineNumber) / 2);
    root.layout({ width: container.clientWidth, height: container.clientHeight });
    clearTimeout(settle);
    if (!line) return;
    const align = () => {
      if (!disposed && pane === active)
        ed.revealLineInCenter(line, monaco.editor.ScrollType.Immediate);
    };
    align();
    if (split) settle = setTimeout(align, 140);
  });
  resize.observe(container);
  const signal = () => container.dispatchEvent(new Event("review-position"));
  let frame;
  const track = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (disposed) return;
      const r = center();
      if (r)
        events.current.at(
          Math.max(
            0,
            groups.findLastIndex((g) => g.start <= r.key),
          ),
        );
      if (manual && !position(manual)) manual = null;
      signal();
    });
  };
  // Native text selection owns drags and multi-clicks. A stationary release
  // on a change selects the hunk only after Monaco finishes handling the click.
  let down = null,
    whole = null,
    publishTimer,
    clickTimer,
    selecting = false;
  const highlights = panes.map((p) => p.ed.createDecorationsCollection());
  function clearHunk() {
    if (!whole) return;
    whole = null;
    for (const h of highlights) h.clear();
  }
  function publish() {
    clearTimeout(publishTimer);
    if (!disposed) events.current.selection(quote() || []);
  }
  function selectGroup(pane, number) {
    const group = pane.map[number - 1]?.group;
    if (group == null) return false;
    const ranges = [];
    for (const p of panes) {
      const first = p.map.findIndex((r) => r.group === group);
      if (first < 0) continue;
      let last = first;
      while (p.map[last + 1]?.group === group) last++;
      const model = p.ed.getModel();
      const range = new monaco.Range(first + 1, 1, last + 1, model.getLineMaxColumn(last + 1));
      ranges.push({ p, range });
    }
    const selected = ranges.find((x) => x.p === pane);
    if (!selected) return false;
    clearHunk();
    active = pane;
    selecting = true;
    try {
      pane.ed.setSelection(selected.range);
      for (const { p, range } of ranges)
        highlights[panes.indexOf(p)].set([
          { range, options: { isWholeLine: true, className: "selectedHunk" } },
        ]);
      whole = ranges.flatMap(({ p, range }) => selectionParts(p.ed.getModel(), range, p.map, f));
      manual = rowPoint(pane.map[number - 1]);
      events.current.at(group);
    } finally {
      selecting = false;
    }
    publish();
    signal();
    return true;
  }
  function atMouse(e) {
    if (
      e.target.closest(
        ".find-widget,.quick-input-widget,.monaco-scrollable-element > .scrollbar,.suggest-widget,.sticky-widget",
      )
    )
      return;
    const pane = panes.find((p) => p.ed.getDomNode().contains(e.target));
    if (!pane) return;
    const t = pane.ed.getTargetAtClientPoint(e.clientX, e.clientY);
    if (!t?.position) return;
    const type = monaco.editor.MouseTargetType;
    if (
      ![
        type.CONTENT_TEXT,
        type.CONTENT_EMPTY,
        type.GUTTER_LINE_NUMBERS,
        type.GUTTER_LINE_DECORATIONS,
      ].includes(t.type)
    )
      return;
    if (e.target.closest(".codicon-folding-expanded,.codicon-folding-collapsed")) return;
    return { pane, pos: t.position };
  }
  function press(e) {
    clearTimeout(clickTimer);
    down = null;
    const hit = atMouse(e);
    if (!hit) return;
    if (e.button === 2) {
      // Do not let a context click collapse the user's selection.
      e.stopPropagation();
      return;
    }
    if (e.button !== 0 || e.detail !== 1 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey)
      return;
    down = { ...hit, x: e.clientX, y: e.clientY };
  }
  function drag(e) {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 3) down = null;
  }
  function release(e) {
    const start = down;
    down = null;
    if (!start || e.button !== 0 || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 3)
      return;
    const hit = atMouse(e);
    if (!hit || start.pane !== hit.pane || start.pos.lineNumber !== hit.pos.lineNumber) return;
    const n = hit.pos.lineNumber;
    if (hit.pane.map[n - 1]?.group == null) return;
    clickTimer = setTimeout(() => {
      if (!disposed) selectGroup(hit.pane, n);
    }, 85);
  }
  function context(e) {
    const hit = atMouse(e);
    if (!hit) return;
    clearTimeout(clickTimer);
    e.preventDefault();
    e.stopPropagation();
    const { pane, pos } = hit;
    active = pane;
    const n = pos.lineNumber;
    const inside = whole
      ? pane.map[n - 1]?.group != null &&
        highlights[panes.indexOf(pane)].getRanges().some((r) => r.containsPosition(pos))
      : pane.ed.getSelections().some((r) => !r.isEmpty() && r.containsPosition(pos));
    if (!inside) {
      clearHunk();
      if (!selectGroup(pane, n)) {
        pane.ed.setPosition(pos);
        manual = rowPoint(pane.map[n - 1]);
        publish();
      }
    }
    const model = pane.ed.getModel();
    const q =
      quote() ||
      selectionParts(model, new monaco.Range(n, 1, n, model.getLineMaxColumn(n)), pane.map, f);
    events.current.menu({
      clientX: e.clientX,
      clientY: e.clientY,
      symbol: pointAt(pos),
      q: q.length ? q : null,
    });
  }
  for (const [name, handler] of Object.entries({
    mousedown: press,
    mousemove: drag,
    mouseup: release,
    contextmenu: context,
  })) {
    container.addEventListener(name, handler, true);
    subs.push({ dispose: () => container.removeEventListener(name, handler, true) });
  }

  for (const pane of panes) {
    const { ed, map } = pane;
    subs.push(
      ed.onDidFocusEditorText(() => {
        active = pane;
      }),
      ed.onDidScrollChange(track),
      ed.onDidLayoutChange(track),
      ed.onDidChangeCursorSelection((e) => {
        if (selecting || disposed || (pane !== active && !ed.hasTextFocus())) return;
        active = pane;
        clearHunk();
        clearTimeout(publishTimer);
        publishTimer = setTimeout(publish, 32);
      }),
      ed.onDidChangeCursorPosition((e) => {
        if (e.source === "mouse" || e.source === "keyboard") {
          active = pane;
          manual = rowPoint(map[e.position.lineNumber - 1]);
          signal();
        }
      }),
      ed.onMouseDown((e) => {
        if (!e.target.position) return;
        active = pane;
        manual = rowPoint(map[e.target.position.lineNumber - 1]);
        signal();
        if ((e.event.ctrlKey || e.event.metaKey) && e.event.leftButton) {
          e.event.preventDefault();
          events.current.inspect(pointAt(e.target.position));
        }
      }),
    );
  }
  if (split) {
    let first = true;
    subs.push(
      root.onDidUpdateDiff(() => {
        if (first) {
          first = false;
          const anchor = manual || requested;
          if (anchor) reveal(anchor, false);
        }
        track();
      }),
    );
  }
  return {
    container,
    quote,
    pointAt,
    position,
    reveal,
    go,
    center: () => rowPoint(center()),
    focus: () => active.ed.focus(),
    get manual() {
      return manual && position(manual) ? manual : null;
    },
    find() {
      active.ed.focus();
      active.ed.getAction("actions.find")?.run();
    },
    layout() {
      root.layout({ width: container.clientWidth, height: container.clientHeight });
    },
    clear() {
      clearHunk();
      active.ed.setPosition(active.ed.getPosition());
      publish();
    },
    wrap(on) {
      root.updateOptions({
        wordWrap: on ? "on" : "off",
        ...(split ? { diffWordWrap: on ? "on" : "off" } : {}),
      });
    },
    dispose() {
      disposed = true;
      clearTimeout(publishTimer);
      clearTimeout(clickTimer);
      resize.disconnect();
      clearTimeout(settle);
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      subs.forEach((s) => s.dispose());
      root.dispose();
      models.forEach((m) => m.dispose());
    },
  };
}

export function MonacoSurface({ code, f, doc, rows, groups, view, wrap, events, initial, ready }) {
  const host = useRef();
  useLayoutEffect(() => {
    const api = attach({ container: host.current, f, doc, rows, groups, view, events, wrap });
    code.current = api;
    if (!api.reveal(initial.current, false)) {
      const anchor = initial.current;
      let r = anchor && rows.find((r) => (anchor.old ? r.a : r.b) === anchor.line);
      const side = view === "old" ? "a" : "b";
      if (r && !r[side]) {
        const index = r.key;
        for (let d = 1; d < rows.length; d++) {
          const adjacent = rows[index + d]?.[side] ? rows[index + d] : rows[index - d];
          if (adjacent?.[side]) {
            r = adjacent;
            break;
          }
        }
      }
      if (!r || !api.reveal({ line: view === "old" ? r.a : r.b, old: view === "old" }, false))
        api.go(0);
    }
    ready();
    return () => {
      events.current.selection([]);
      initial.current = api.center();
      code.current = null;
      api.dispose();
    };
  }, [view, rows]);
  useLayoutEffect(() => {
    code.current?.wrap(wrap);
  }, [wrap]);
  return <div className="monacoHost" ref={host} />;
}
