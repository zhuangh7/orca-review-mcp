import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CornerDownRight } from "lucide-react";

// The reviewer owns focus. Scrolling never selects a suggested story or starts a model turn.
export function useJourney({ f, idx, doc, code, Right, now }) {
  const focus = useRef(null);
  const [point, P] = useState(null),
    [note, N] = useState(null);
  useEffect(() => {
    N(null);
  }, [now]);
  useEffect(() => {
    const box = code.current;
    focus.current = null;
    P(null);
    if (!box || !f || !doc) return;
    let marked, timer;
    function update() {
      const rect = box.getBoundingClientRect();
      const visible = (el) => {
        const r = el?.getBoundingClientRect();
        return r && r.bottom > rect.top && r.top < rect.bottom;
      };
      if (!visible(focus.current)) focus.current = null;
      const el =
        focus.current ||
        (note?.file === f.path && note.line
          ? box.querySelector("[data-" + (note.old ? "a" : "b") + '="' + note.line + '"]')
          : null);
      marked?.classList.remove("guideFocus");
      if (!visible(el)) {
        P(null);
        return;
      }
      marked = el;
      marked.classList.add("guideFocus");
      P({
        line: +(el.dataset.b || el.dataset.a),
        right: rect.right,
        top: el.getBoundingClientRect().top + 11,
      });
    }
    function click(e) {
      const row = e.target.closest(".line");
      if (!row) return;
      focus.current = row;
      update();
    }
    const scroll = () => {
      clearTimeout(timer);
      timer = setTimeout(update, 90);
    };
    const watcher = new ResizeObserver(update);
    watcher.observe(box);
    box.addEventListener("scroll", scroll);
    box.addEventListener("click", click);
    const frame = requestAnimationFrame(update);
    return () => {
      watcher.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      marked?.classList.remove("guideFocus");
      box.removeEventListener("scroll", scroll);
      box.removeEventListener("click", click);
    };
  }, [idx, doc, now, note]);
  function explain(text, line, file = f?.path, old = false) {
    N({ text, line, file, old });
  }
  const [expanded, Expand] = useState(false);
  useEffect(() => Expand(false), [note, idx]);
  const tip =
    point && note?.file === f?.path && note?.line === point.line && note.text
      ? createPortal(
          <>
            <button
              className="edgeBadge"
              style={{ left: point.right - 6, top: point.top }}
              onClick={() => {
                Right(true);
                Expand(!expanded);
              }}
              aria-expanded={expanded}
              title={note.text}
            >
              <CornerDownRight />
              说明
            </button>
            {expanded && (
              <button
                className="focusAnswer"
                style={{
                  right: innerWidth - point.right + 18,
                  top: Math.max(54, Math.min(innerHeight - 236, point.top + 18)),
                }}
                onClick={() => Expand(false)}
              >
                {note.text}
              </button>
            )}
          </>,
          document.body,
        )
      : null;
  return { focus, point, tip, explain };
}
