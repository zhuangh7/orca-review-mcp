import React, { useEffect, useRef, useState } from "react";

// The reviewer owns focus. Scrolling never selects a suggested story or starts a model turn.
export function useJourney({ f, idx, doc, code, Right, now }) {
  const focus = useRef(null);
  const [point, P] = useState(null),
    [note, N] = useState(null);
  useEffect(() => {
    N(null);
  }, [now]);
  useEffect(() => {
    focus.current = null;
    P(null);
    if (!f || !doc) return;
    function update() {
      const api = code.current;
      focus.current = api?.manual;
      const target = focus.current || (note?.file === f.path ? note : null);
      P((target && api?.position(target)) || null);
    }
    document.addEventListener("review-position", update, true);
    update();
    return () => document.removeEventListener("review-position", update, true);
  }, [idx, doc, now, note]);
  function explain(text, line, file = f?.path, old = false) {
    N({ text, line, file, old });
  }
  return { focus, point, explain };
}
