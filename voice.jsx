import { usePush } from "./push";
import { createPortal } from "react-dom";
import React, { useRef, useState, useEffect } from "react";
import { Mic, Volume2, Square, CornerDownLeft } from "lucide-react";
const api = window.review;
export function number(s) {
  s = s.replace(/两/g, "二");
  if (/^\d+$/.test(s)) return Number(s);
  const digits = "零一二三四五六七八九";
  let sum = 0,
    n = 0;
  for (const x of s) {
    const i = digits.indexOf(x);
    if (i >= 0) n = n * 10 + i;
    else {
      sum += (n || 1) * ({ 十: 10, 百: 100, 千: 1000 }[x] || 0);
      n = 0;
    }
  }
  return sum + n;
}
const plain = (s) =>
  s
    .replace(/```[\s\S]*?```/g, "代码详见面板。")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[`*_#>|]/g, "")
    .slice(0, 1200);
export function Voice({ run, last, busy, enabled, visible, scope, show }) {
  const [status, S] = useState(""),
    [heard, H] = useState(""),
    [input, I] = useState(""),
    [open, O] = useState(false),
    [active, A] = useState(false),
    [reading, R] = useState(false);
  const latest = useRef(),
    epoch = useRef(0);
  latest.current = { run, last };
  const stop = () => {
    epoch.current++;
    api.voice("stop").catch(() => {});
    A(false);
    R(false);
    S("");
  };
  useEffect(() => {
    const blur = () => stop();
    const key = (e) => {
      if (e.key === "Escape") stop();
    };
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", key);
      stop();
    };
  }, [scope]);
  useEffect(() => {
    if (!visible) stop();
  }, [visible]);
  const stage = usePush({ enabled, busy, stop, start, show, scope });
  async function start(op, initial) {
    stop();
    O(op !== "push");
    if (op === "verify") {
      I(initial);
      S("请确认识别内容");
      return;
    }
    const id = epoch.current;
    const live = () => id === epoch.current;
    let idle = 0;
    try {
      if (op === "mic") A(true);
      do {
        let text = initial;
        if (op === "mic") {
          S("正在听 · 停顿后发送");
          const a = await api.voice("listen");
          if (!live() || a.stopped) {
            if (live()) S("");
            return;
          }
          if (!a.text) {
            if (++idle >= 2) {
              S("暂未听到声音，已暂停");
              return;
            }
            continue;
          }
          idle = 0;
          text = a.text;
          if (a.score < 0.16) {
            I(text);
            S("请核对识别结果后再发送");
            return;
          }
        }
        let reply;
        if (op === "read") reply = latest.current.last;
        else {
          H(text);
          I("");
          if (/^(结束语音|停止语音|退出语音)[。！]?$/.test(text)) {
            stop();
            return;
          }
          S("正在处理…");
          reply = text.startsWith("再读一遍")
            ? latest.current.last
            : await latest.current.run(text, live);
        }
        if (!live()) return;
        if (reply) {
          S("正在朗读");
          R(true);
          const result = await api.voice("speak", plain(reply));
          if (!live() || result.stopped) return;
          R(false);
          await new Promise((ok) => setTimeout(ok, 450));
        }
        S("");
      } while (op === "mic" && live());
    } catch (e) {
      if (live()) S(e.message.split("Error: ").at(-1));
    } finally {
      if (live()) {
        A(false);
        R(false);
      }
    }
  }
  return (
    <div className="voice">
      {stage &&
        createPortal(
          <div className="pushHud" role="status">
            <Mic />
            {stage}
          </div>,
          document.body,
        )}
      {!open && status && (
        <div className="voiceState">
          {status} · {heard}
        </div>
      )}
      <div className="vrow">
        <button
          className={active ? "hearing" : ""}
          disabled={!active && (!enabled || busy)}
          onClick={() => (active ? stop() : start("mic"))}
          title="仅在开启后使用麦克风，切走窗口即暂停"
        >
          {active ? <Square /> : <Mic />}
          {active ? "停止对话" : "连续对话"}
        </button>
        <button disabled={!last && !reading} onClick={() => (reading ? stop() : start("read"))}>
          <Volume2 />
          {reading ? "停止朗读" : "朗读"}
        </button>
        <button
          onClick={() => {
            if (open) stop();
            O(!open);
          }}
        >
          {open ? "收起" : "指令"}
        </button>
      </div>
      {open && (
        <div className="vbox">
          <div role="status">{status || "下一处变更 · 跳到第三十五行 · 解释这段代码"}</div>
          {heard && (
            <div className="heard" title={heard}>
              你说　{heard}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (input.trim() && !busy && enabled) start("text", input.trim());
            }}
          >
            <input
              disabled={active}
              placeholder="输入指令或修正识别结果"
              value={input}
              onChange={(e) => I(e.target.value)}
            />
            <button title="执行并朗读" disabled={!input.trim() || !enabled || busy || active}>
              <CornerDownLeft />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
