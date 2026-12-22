import { useEffect, useRef, useState } from "react";
const api = window.review;
export function usePush({ enabled, busy, stop, start, show, scope }) {
  const latest = useRef();
  latest.current = { enabled, busy, stop, start, show };
  const [stage, set] = useState("");
  useEffect(() => {
    let current = null,
      timer,
      alive = true;
    function release(t) {
      if (!t) return;
      clearTimeout(t.limit);
      t.stream?.getTracks().forEach((x) => x.stop());
      t.node?.disconnect();
      t.ctx?.close().catch(() => {});
    }
    function cancel() {
      const t = current;
      current = null;
      release(t);
      clearTimeout(timer);
      if (alive) set("");
    }
    function fail(s) {
      cancel();
      if (alive) {
        set(s);
        timer = setTimeout(() => set(""), 3400);
      }
    }
    async function down(e) {
      if (
        e.code !== "Space" ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey ||
        e.shiftKey ||
        e.isComposing ||
        (e.target.closest?.("input,textarea,select,[contenteditable=true]") &&
          !e.target.closest?.(".monacoHost .inputarea,.monacoHost .native-edit-context"))
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || current) return;
      const x = latest.current;
      if (!x.enabled || x.busy) return fail(x.busy ? "正在回答，请稍候" : "当前代码尚未就绪");
      x.stop();
      const t = (current = { chunks: [], n: 0 });
      clearTimeout(timer);
      set("正在连接麦克风");
      t.limit = setTimeout(() => {
        if (current === t) up({ code: "Space" });
      }, 59000);
      try {
        t.mock = await api.voice("fixture");
        if (current !== t || t.sent) return;
        if (!t.mock) {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true },
            video: false,
          });
          if (current !== t || t.sent) {
            stream.getTracks().forEach((x) => x.stop());
            return;
          }
          t.stream = stream;
          const ctx = (t.ctx = new AudioContext({ sampleRate: 16000 }));
          const source = ctx.createMediaStreamSource(stream),
            node = (t.node = ctx.createScriptProcessor(1024, 1, 1));
          node.onaudioprocess = (event) => {
            if (current !== t) return;
            const chunk = Int16Array.from(event.inputBuffer.getChannelData(0), (x) =>
              Math.max(-32768, Math.min(32767, Math.round(x * 32767))),
            );
            t.chunks.push(chunk);
            t.n += chunk.length;
          };
          source.connect(node);
          node.connect(ctx.destination);
          await ctx.resume();
        }
        if (current === t) set("正在听  ·  松开空格发送");
      } catch {
        if (current === t) fail("麦克风不可用，请检查 Windows 权限");
      }
    }
    async function up(e) {
      if (e.code !== "Space" || !current || current.sent) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const t = current;
      t.sent = true;
      release(t);
      if (!t.mock && t.n < 3200) return fail("按住空格，说完后松开");
      set("正在识别");
      try {
        const samples = new Int16Array(t.n + 16000);
        let i = 0;
        for (const a of t.chunks) {
          samples.set(a, i);
          i += a.length;
        }
        const v = await api.voice("pcm", new Uint8Array(samples.buffer));
        if (t !== current) return;
        if (!v.text) return fail("没有听清，请重试");
        cancel();
        latest.current.show();
        latest.current.start(v.score < 0.16 ? "verify" : "push", v.text);
      } catch {
        if (current === t) fail("无法识别这句话，请重试");
      }
    }
    function escape(e) {
      if (e.key === "Escape") cancel();
    }
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", cancel);
    return () => {
      alive = false;
      cancel();
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", cancel);
    };
  }, [scope]);
  return stage;
}
