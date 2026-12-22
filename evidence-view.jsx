import React, { useState, useCallback, useEffect } from "react";
const related = (path, list) => list.some((s) => path === s || path.endsWith("/" + s));
export function useEvidence(code, file, files, right, wide) {
  const [paths, setPaths] = useState([]);
  const [wire, setWire] = useState(null);
  const preview = useCallback(
    (list) => setPaths((prev) => (!prev.length && !list.length ? prev : list)),
    [],
  );
  useEffect(() => {
    const leaves = document.querySelectorAll("[data-source-path]");
    for (const el of leaves)
      if (paths.length) el.dataset.evidence = related(el.dataset.sourcePath, paths) ? "hit" : "dim";
    return () => {
      for (const el of leaves) delete el.dataset.evidence;
    };
  }, [paths, files]);
  useEffect(() => {
    if (!right) setPaths([]);
  }, [right]);
  useEffect(() => {
    let timer, frame;
    function clear() {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      setWire(null);
    }
    function show(e) {
      clear();
      const { target, line, old } = e.detail;
      function draw() {
        if (!target?.isConnected) return;
        const anchor = code.current?.position({ line, old });
        const r = target.getBoundingClientRect(),
          box = target.closest(".messages")?.getBoundingClientRect();
        if (!anchor || !box || r.bottom < box.top || r.top > box.bottom) {
          setWire(null);
          return;
        }
        const a = r.left,
          b = r.top + r.height / 2,
          c = anchor.right - 26,
          d = anchor.top;
        setWire({ a, b, c, d, key: performance.now() });
      }
      frame = requestAnimationFrame(draw);
      timer = setTimeout(clear, 6500);
    }
    document.addEventListener("evidence-reveal", show);
    window.addEventListener("resize", clear);
    const scrolled = (e) => {
      if (e.target.closest?.(".messages,.monacoHost")) clear();
    };
    document.addEventListener("scroll", scrolled, true);
    document.addEventListener("wheel", clear, true);
    document.addEventListener("pointerdown", clear, true);
    return () => {
      clear();
      document.removeEventListener("evidence-reveal", show);
      window.removeEventListener("resize", clear);
      document.removeEventListener("scroll", scrolled, true);
      document.removeEventListener("wheel", clear, true);
      document.removeEventListener("pointerdown", clear, true);
    };
  }, [file?.path, right, wide]);
  const overlay = (
    <>
      {paths.length > 0 && right && (
        <div className="filePreview" aria-hidden="true">
          {[...new Set(paths)].map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}
      {right && !wide && wire && (
        <svg key={wire.key} className="citationWire" aria-hidden="true">
          <path
            pathLength="1"
            d={
              "M" +
              wire.a +
              " " +
              wire.b +
              " C" +
              (wire.a - 62) +
              " " +
              wire.b +
              " " +
              (wire.c + 52) +
              " " +
              wire.d +
              " " +
              wire.c +
              " " +
              wire.d
            }
          />
          <circle cx={wire.c} cy={wire.d} r="4" />
        </svg>
      )}
    </>
  );
  return { preview, overlay };
}
