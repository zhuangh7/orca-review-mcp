import { checkEvidence } from "./evidence.mjs";
import { useEvidence } from "./evidence-view";
import { decodeAnswer } from "./html-answer.mjs";
import { ground, unpack } from "./graph.mjs";
import { useTimeline } from "./timeline";
import { useJourney } from "./journey";
import { Voice, number } from "./voice";
import React, { useState as state, useEffect as effect, useRef as ref, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { Answer } from "./answer";
import { candidates } from "./answer.mjs";
import { Button as B } from "../src/renderer/src/components/ui/button";
import {
  GitPullRequest,
  GitBranch,
  GitCommitHorizontal,
  RefreshCw,
  Search,
  Check,
  ChevronDown,
  ChevronUp,
  ArrowUp,
  FileCode2,
  Square,
  Sun,
  Moon,
  X,
  MessagesSquare,
  PanelLeft,
  WrapText,
  Copy,
  ArrowRight,
  Code2,
  LoaderCircle,
  CheckCheck,
  FolderGit2,
} from "lucide-react";
import { Explorer, Relations } from "./explorer";
import { Reader, Tree, Grip } from "./reader";
import { context } from "./diff";
import { mergeRefs, selectionContext } from "./selection.mjs";
const rangeName = (q) =>
  (q.side === "old" ? "旧" : "新") +
  " · " +
  base(q.file) +
  ":" +
  q.start +
  (q.end !== q.start ? "–" + q.end : "");
const api = window.review,
  base = (x) => x.split("/").pop(),
  error = (e) => e.message.split("Error: ").at(-1);
const sum = (a, k) => a.reduce((s, f) => s + (f[k] || 0), 0);
const askAll =
  "审查整组变更。优先找影响正确性的缺陷，按严重程度列出位置、触发条件、影响和最小修复建议。没有可靠问题就直说，并给出测试建议。";
function App() {
  const [fork, Fork] = state(null),
    [copied, Copied] = state(false);
  effect(() => {
    api.branch().then((x) => {
      if (x) Fork(x);
    });
    return api.onBranch(Fork);
  }, []);
  const [tree, T] = state(null),
    [trees, TS] = state([]),
    [commits, C] = state([]),
    [rev, R] = state("work"),
    [data, D] = state({ files: [] }),
    [idx, I] = state(0),
    [docs, F] = state({}),
    [busy, L] = state(true),
    [err, E] = state(""),
    [warn, W] = state(""),
    [ready, A] = state(null),
    [chat, H] = state([]),
    [thinking, Q] = state(""),
    [text, V] = state(""),
    [quotes, U] = state([]),
    [menu, M] = state(null),
    [dark, Bg] = state(localStorage.theme === "dark"),
    [wrap, Wrap] = state(true),
    [left, Left] = state(false),
    [query, S] = state(""),
    [seen, K] = state([]),
    [right, setRight] = state(false),
    positions = ref({});
  const [target, Target] = state(null),
    [miss, Miss] = state(false),
    checked = ref(null);
  const [mode, Mode] = state("caller");
  const ai =
    mode === "new"
      ? "agy · 新会话"
      : tree?.link
        ? /agy|antigravity/i.test(tree.link.caller)
          ? "agy"
          : /codex/i.test(tree.link.caller)
            ? "Codex"
            : tree.link.caller
        : "Codex";
  const [connected, Connected] = state(true),
    previous = ref([]);
  effect(
    () =>
      api.onProgress?.((label) => {
        if (label === null) {
          Connected(false);
          if (mode === "caller") A(false);
        } else if (lock.current) Q(ai + " · " + label);
      }),
    [ai],
  );
  function Right(open) {
    if (open) Left(false);
    else Wide(false);
    setRight(open);
  }
  const [liveRefs, LiveRefs] = state([]);
  const currentRefs = () => mergeRefs(code.current?.quote() || [], quotes);
  const [wide, Wide] = state(false),
    [archive, Archive] = state(null);
  const gen = ref(0),
    version = ref(0),
    code = ref(),
    input = ref(),
    chatBox = ref(),
    cache = ref({}),
    lock = ref(false),
    filter = ref();
  const [repo, Repo] = state(false),
    [paths, Paths] = state(null),
    [problem, Problem] = state(""),
    [rel, Rel] = state(null),
    [back, Back] = state([]),
    seq = ref(0),
    listTask = ref(null);
  const files = data.files,
    items = useMemo(() => {
      const changed = new Set(files.map((x) => x.path));
      return [
        ...files,
        ...(paths || [])
          .filter((path) => !changed.has(path))
          .map((path) => ({ path, plain: true })),
      ].map((x, i) => ({ ...x, i }));
    }, [files, paths]),
    f = items[idx],
    doc = docs[idx];
  async function loadRepo() {
    Repo(true);
    if (paths || !data.now) return;
    const g = gen.current;
    try {
      listTask.current ??= api.repo(data.now, { op: "list" });
      const v = await listTask.current;
      if (g === gen.current) {
        Paths(v);
        Problem("");
      }
    } catch (e) {
      if (g === gen.current) {
        listTask.current = null;
        Problem(error(e));
      }
    }
  }
  const [destination, Dest] = state(null);
  const evidence = useEvidence(code, f, files, right, wide);
  function move(file, line, showTree = true, link) {
    Wide(false);
    const here = code.current?.center();
    Back((b) => [...b.slice(-39), { file: f.path, line: here?.line || 1, old: here?.old }]);
    S("");
    Dest({ file, line, link, old: link?.old });
    if (showTree) loadRepo();
  }
  function goBack() {
    if (!back.length) return;
    Dest(back.at(-1));
    Back(back.slice(0, -1));
    S("");
  }
  effect(() => {
    if (!destination) return;
    const i = items.findIndex((x) => x.path === destination.file);
    if (i < 0 && !paths) return;
    if (i >= 0) {
      jump(i);
      Target({ i, line: destination.line, old: destination.old, link: destination.link });
    } else Miss(true);
    Dest(null);
  }, [destination, items]);
  async function inspect(point, tab = "def") {
    if (!point || !f) return;
    const { symbol, line, column, text } = point;
    const id = ++seq.current;
    Right(false);
    Left(true);
    M(null);
    Rel({ symbol, tab, id, loading: true });
    try {
      const result = await api.repo(data.now, {
        op: "symbol",
        file: f.path,
        symbol,
        line: rev === "work" || f.plain ? line : 0,
        column,
        text,
      });
      if (id !== seq.current) return;
      Rel({ ...result, symbol, tab, id: id + "r" });
      if (tab === "def") {
        const defs = result.rows.filter((r) => r.kind === "def");
        const candidates = defs.length ? defs : result.rows.filter((r) => r.kind === "decl");
        if (result.engine === "clangd" && candidates.length === 1)
          move(candidates[0].file, candidates[0].line);
      }
    } catch (e) {
      if (id === seq.current) Rel({ symbol, tab, id, error: error(e) });
    }
  }
  const commit = commits.find((c) => c.id === rev);
  const get = async (i, d = data, g = gen.current) => {
    const table = cache.current;
    if (!table[i])
      table[i] = (
        i < d.files.length
          ? api.diff(d.now, d.files[i].originalIndex ?? i)
          : api
              .repo(d.now, { op: "read", file: items[i].path })
              .then((text) => ({ before: text, after: text, plain: true }))
      )
        .then((v) => {
          if (gen.current === g) F((ds) => ({ ...ds, [i]: v }));
          return v;
        })
        .catch((e) => {
          delete table[i];
          if (gen.current === g) F((ds) => ({ ...ds, [i]: { fail: error(e) } }));
          return null;
        });
    return await table[i];
  };
  async function verify(stories) {
    const g = gen.current,
      all = files.slice(),
      external = new Map();
    let loaded = false;
    const extra = async (file) => {
      if (
        !file ||
        file.length > 500 ||
        /^(?:[a-z]:|[/\\])|(?:^|[/\\])\.\.(?:$|[/\\])/i.test(file) ||
        external.size >= 6
      )
        return -1;
      if (!loaded) {
        listTask.current ??= api.repo(data.now, { op: "list" });
        const listed = await listTask.current.catch(() => null);
        if (g !== gen.current || !listed) return -1;
        Paths(listed);
        const changed = new Set(files.map((f) => f.path));
        for (const path of listed) if (!changed.has(path)) all.push({ path });
        loaded = true;
      }
      return all.findIndex((f) => f.path === file);
    };
    return ground(
      stories,
      all,
      async (i) => {
        if (g !== gen.current) return;
        if (i < files.length) return get(i);
        if (!external.has(i) && external.size < 6) {
          const v = await api.repo(data.now, { op: "read", file: all[i].path }).catch(() => null);
          if (g !== gen.current || typeof v !== "string") return;
          const d = { before: v, after: v, plain: true };
          external.set(i, d);
          cache.current[i] = Promise.resolve(d);
          F((ds) => ({ ...ds, [i]: d }));
        }
        return external.get(i);
      },
      extra,
    );
  }
  async function open(t, r = "work", auto = false) {
    if (!t || lock.current) return;
    const g = ++gen.current;
    Archive(null);
    Wide(false);
    Right(false);
    Repo(false);
    Paths(null);
    Problem("");
    Rel(null);
    Dest(null);
    Back([]);
    seq.current++;
    listTask.current = null;
    positions.current = {};
    previous.current = [];
    Target(null);
    Miss(false);
    L(true);
    R(r);
    E("");
    H([]);
    U([]);
    M(null);
    S("");
    I(0);
    K([]);
    V("");
    D({ files: [] });
    F({});
    cache.current = {};
    try {
      const d = await api.open(t.id, r);
      if (g !== gen.current) return;
      if (auto && !d.files.length) {
        const hist = await api.history(t.id);
        if (g !== gen.current) return;
        if (hist.items.length) {
          C(hist.items);
          return open(t, hist.items[0].id);
        }
      }
      d.files = d.files
        .map((x, originalIndex) => ({ ...x, originalIndex }))
        .sort((x, y) => {
          const a = x.path.split("/"),
            b = y.path.split("/");
          for (let i = 0; i < Math.min(a.length, b.length); i++) {
            const leafA = i === a.length - 1,
              leafB = i === b.length - 1;
            if (leafA !== leafB) return leafA ? 1 : -1;
            if (a[i] !== b[i]) return a[i].localeCompare(b[i], "en", { numeric: true });
          }
          return 0;
        });
      D(d);
      L(false);
      const first = Math.max(
        0,
        d.files.findIndex((x) => x.path === t.link?.file),
      );
      I(first);
      if (d.files.length) await get(first, d, g);
    } catch (e) {
      if (g === gen.current) {
        E(error(e));
        L(false);
      }
    }
  }
  async function select(t) {
    if (!t || lock.current) return;
    const token = ++version.current;
    T(t);
    C([]);
    W("");
    open(t, t.link?.revision || "work", !t.link);
    if (t.link) {
      A(true);
      return;
    }
    try {
      const h = await api.history(t.id);
      if (token === version.current) C(h.items);
    } catch (e) {
      if (token === version.current) W("提交记录加载失败 · 点击刷新重试");
    }
  }
  const list = () =>
    api
      .trees()
      .then(TS)
      .catch(() => W("项目列表未载入 · 点击刷新重试"));
  effect(() => {
    api.recent().then((t) => {
      TS([t]);
      select(t);
      if (!t.link) {
        list();
        api.ready().then(A);
      }
    });
  }, []);
  effect(() => {
    localStorage.theme = dark ? "dark" : "light";
    document.documentElement.className = localStorage.theme;
  }, [dark]);
  effect(() => {
    M(null);
  }, [idx, data]);
  effect(() => {
    const box = chatBox.current;
    if (!box || !chat.length) return;
    if (thinking) box.scrollTop = box.scrollHeight;
    else if (box.lastElementChild)
      box.scrollTop +=
        box.lastElementChild.getBoundingClientRect().top - box.getBoundingClientRect().top - 12;
  }, [chat, thinking]);
  function resizeAnswer(next) {
    Wide(next);
  }
  async function visit(file, line, link) {
    const stamp = gen.current;
    let hits = candidates(
      items.map((x) => x.path),
      file,
    );
    if (link?.old) {
      const renamed = files.find((x) => x.oldPath === file);
      if (renamed) hits = [renamed.path];
    }
    if (!hits.length) {
      listTask.current ??= api.repo(data.now, { op: "list" });
      const list = await listTask.current;
      if (stamp !== gen.current) return;
      hits = candidates(list, file);
      if (hits.length === 1) Paths(list);
    }
    if (!hits.length) return "仓库中没有找到 " + file;
    if (hits.length > 1) return "存在多个同名文件，请用完整路径定位。";
    move(hits[0], line, false, link);
  }
  async function validateAnswer(parsed) {
    const epoch = gen.current;
    return checkEvidence(parsed.citations, async (path) => {
      if (epoch !== gen.current) return null;
      const changed = files.findIndex((x) => x.path === path || x.oldPath === path);
      if (changed >= 0) return get(changed);
      if (rev !== "work") return null;
      listTask.current ??= api.repo(data.now, { op: "list" });
      const list = await listTask.current;
      if (epoch !== gen.current || !list.includes(path)) return null;
      const after = await api.repo(data.now, { op: "read", file: path });
      return { before: after, after };
    });
  }
  async function previousAnswer() {
    const stamp = gen.current;
    const row = await api.lastAnswer(data.now).catch(() => null);
    if (gen.current !== stamp) return;
    if (!row) {
      Archive(false);
      return;
    }
    const parsed = row.answer.trimStart().startsWith("<") ? {} : unpack(row.answer);
    const answer = typeof parsed.answer === "string" ? parsed.answer : row.answer;
    const evidence = await validateAnswer(decodeAnswer(answer));
    if (stamp !== gen.current) return;
    Archive({
      ...row,
      evidence,
      answer,
      html: /^\s*<(?:article|p|section|h[1-6]|table|div)\b/i.test(answer),
      archived: true,
      ai: "Codex",
      refs: [],
    });
  }
  const jump = (i) => {
    if (i < 0 || i >= items.length) return;
    if (code.current) positions.current[idx] = code.current.center();
    Miss(false);
    I(i);
    get(i);
    requestAnimationFrame(() =>
      document.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" }),
    );
  };
  const cite = (q) => {
    M(null);
    if (q?.length) {
      Right(true);
      U((a) => mergeRefs(a, q));
      setTimeout(() => input.current?.focus(), 0);
    }
  };
  const mark = () => {
    if (f?.plain || !f || !doc || doc.fail) return;
    if (seen.includes(idx)) K(seen.filter((i) => i !== idx));
    else {
      K([...seen, idx]);
      for (let k = 1; k < files.length; k++) {
        const j = (idx + k) % files.length;
        if (!seen.includes(j)) {
          jump(j);
          break;
        }
      }
    }
  };
  async function send(
    question = text,
    refs = currentRefs(),
    all = false,
    spoken = false,
    diagram = null,
    live = () => true,
  ) {
    if (lock.current || !f || !ready) return;
    question = question.trim() || (refs.length ? "解释选中代码的作用、改动原因和潜在风险。" : "");
    if (!question) return;
    Right(true);
    lock.current = true;
    Q("整理变更上下文");
    M(null);
    const row = {
      ai,
      question: question.replace(/（关注位置 .*）$/, ""),
      refs,
      file: all ? "整组变更" : diagram?.node.file || f.path,
    };
    const history = chat
      .filter((x) => x.answer)
      .slice(-5)
      .map((x) => [
        x.file,
        x.refs
          .map((p) => p.ref)
          .join("\n")
          .slice(0, 2000),
        x.question,
        (x.plain || x.answer).slice(0, 2200),
      ]);
    H((a) => [...a, row]);
    if (!all && !diagram) {
      U([]);
      if (!spoken && question !== askAll && question !== "解释这段代码，指出具体风险和触发条件。")
        V("");
    }
    try {
      const ids = [
        ...new Set([
          diagram?.node.i ?? idx,
          ...refs.map((p) => items.findIndex((x) => x.path === p.file || x.oldPath === p.file)),
          ...(all ? files.map((_, i) => i) : []),
        ]),
      ]
        .filter((i) => i >= 0)
        .slice(0, all ? 24 : 10);
      let snippets = [];
      let partial = ids.length < files.length;
      for (let i of ids) {
        if (lock.current === "stop") throw Error("已停止");
        const d = await get(i);
        if (i === idx && (!d || d.skip) && !all) throw Error("当前文件没有可读文本");
        if (!d || d.skip) partial = true;
        snippets.push(
          d.plain
            ? "当前工作树 " +
                items[i].path +
                "\n" +
                (refs
                  .filter((x) => x.file === items[i].path)
                  .map((x) =>
                    d.after
                      .split("\n")
                      .slice(Math.max(0, x.start - 18), x.end + 18)
                      .join("\n"),
                  )
                  .join("\n") || d.after.slice(0, 3200))
            : context(items[i], d, 65000, refs),
        );
      }
      if (lock.current === "stop") throw Error("已停止");
      if (snippets.join("").length > 70000) {
        partial = true;
        let left = 68000;
        snippets = snippets.map((v, j) => {
          const share = Math.floor(left / (snippets.length - j));
          const cap = j === 0 && !all ? Math.max(30000, share) : share;
          left -= Math.min(cap, v.length);
          return v.length > cap ? v.slice(0, cap) + "\n[已截断]" : v;
        });
      }
      partial =
        partial || snippets.some((s) => s.includes("[内容已截断]") || s.includes("[差异不可用]"));
      const scope =
        f.plain && !all
          ? "仓库文件 · 实时工作树"
          : partial
            ? "随问附带 " + ids.length + " 个文件"
            : ids.length + " 个变更文件";
      const redraw = !all;

      const mapping = files
        .map((x, i) => "@" + i + " " + x.path)
        .join("\n")
        .slice(0, 6500);
      const prompt = JSON.stringify({
        scope,
        project: tree.name,
        branch: tree.branch,
        revision: f.plain ? "实时工作树" : commit || "工作区 vs " + data.head,
        files: mapping,
        current: row.file,
        previous: all ? [] : history,
        selection: [
          ...selectionContext(refs),
          ...(redraw &&
          timeline.context &&
          !diagram &&
          timeline.context.file === f.path &&
          !refs.length
            ? [timeline.context.ref]
            : []),
        ],
        diff: snippets.join("\n").slice(0, 71000),
        question,
      });
      Q(ai + " 正在审查");
      let answer = await api.ask(data.now, prompt, all && !partial, mode);
      const parsed = decodeAnswer(answer);
      row.evidence = await validateAnswer(parsed);
      let updated = false;
      if (parsed.graph && live()) {
        const result = await verify([parsed.graph]);
        if (live() && result.stories.length) {
          row.diagram = timeline.update(result, parsed.speech);
          updated = true;
        }
      }
      H((a) => [
        ...a.slice(0, -1),
        { ...row, answer, html: true, plain: parsed.plain, speech: parsed.speech, scope },
      ]);
      return updated && spoken ? { spoken: parsed.speech } : parsed.speech || parsed.plain;
    } catch (e) {
      H((a) => [...a.slice(0, -1), { ...row, fail: error(e) }]);
    } finally {
      lock.current = false;
      Q("");
      if (!spoken && !all && document.activeElement === document.body) input.current?.focus();
    }
  }
  effect(() => {
    const key = (e) => {
      if (
        e.target.closest(".monacoHost") &&
        !e.target.closest(".inputarea,.native-edit-context") &&
        e.target.closest("input,textarea")
      )
        return;
      if (e.key === "F12") {
        e.stopPropagation();
        e.preventDefault();
        inspect(code.current?.pointAt(), e.shiftKey ? "in" : "def");
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.key === "Escape") {
        if (wide && !e.target.closest("input,textarea")) {
          Wide(false);
          return;
        }
        M(null);
        if (document.activeElement === input.current) code.current?.focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l" && !e.target.closest(".ai")) {
        e.stopPropagation();
        e.preventDefault();
        cite(code.current?.quote());
        return;
      }
      if (e.target.closest(".monacoHost .find-widget,.monacoHost .quick-input-widget")) return;
      if (
        e.target.closest("input:not(.inputarea),textarea:not(.inputarea),select") ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (["j", "k", "v"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.key === "j") jump(idx + 1);
      if (e.key === "k") jump(idx - 1);
      if (e.key === "v") mark();
      if (e.key === "/") {
        e.preventDefault();
        Right(false);
        Left(true);
        setTimeout(() => filter.current?.focus(), 0);
      }
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  });
  const onMenu = ({ q, symbol, clientX, clientY }) =>
    M({
      q,
      symbol,
      x: Math.max(6, Math.min(clientX, innerWidth - 235)),
      y: Math.max(6, Math.min(clientY, innerHeight - 224)),
    });
  async function voiceCommand(raw, live) {
    if (!f || !doc || lock.current) throw Error("请等待当前代码加载完成");
    const norm = (s) =>
      s
        .normalize("NFKC")
        .replace(/[\s。！？，、]/g, "")
        .toLowerCase();
    const v = norm(raw)
      .replace(/^(?:我们)?先看第([零一二三四五六七八九十0-9]+)个文件$/, "第$1个文件")
      .replace("看下一处修改", "下一处变更");
    const graphFocus = timeline.context;
    if (
      graphFocus &&
      graphFocus.file === f.path &&
      /^(?:请|帮我)?画出/.test(v) &&
      !code.current?.quote()?.length &&
      !quotes.length &&
      !journey.focus.current
    ) {
      const result = await send(raw, [graphFocus], false, true, null, live);
      return result?.spoken || result;
    }
    const sequence =
      !code.current?.quote()?.length && !quotes.length && timeline.command(raw, live);
    if (sequence) return sequence;
    if (v === "第一处变更") {
      if (!code.current?.go(0)) throw Error("当前视图没有变更");
      return;
    }
    if (/^(返回|返回上一处|回去)$/.test(v)) {
      goBack();
      return;
    }
    if (/^[上下]一(处变更|个改动|段|个变更)$/.test(v)) {
      code.current.container.dispatchEvent(
        new KeyboardEvent("keydown", { key: "F7", shiftKey: v[0] === "上", bubbles: true }),
      );
      return;
    }
    const ordinal = v.match(/^(?:打开|跳到|切到)?第([零一二三四五六七八九两十百千\d]+)个文件$/);
    if (ordinal || /^[上下]一个文件$/.test(v)) {
      const i = ordinal ? number(ordinal[1]) - 1 : idx + (v[0] === "上" ? -1 : 1);
      if (!files[i]) throw Error("超出变更文件范围");
      jump(i);
      await get(i);
      return;
    }
    const line = v.match(
      /^(?:跳到|跳转到|定位到|转到|打开)?第?([零一二三四五六七八九两十百千\d]+)行$/,
    );
    if (line) {
      const n = number(line[1]);
      if (n < 1 || n > doc.after.split("\n").length) throw Error("行号超出当前文件");
      Target({ i: idx, line: n });
      return;
    }
    const selected = code.current?.quote();
    if (/^(查看定义|查看调用关系|跳到定义)$/.test(v) && code.current?.pointAt()) {
      await inspect(code.current?.pointAt(), v.includes("调用") ? "in" : "def");
      return;
    }
    const named = v.match(/^(?:我们)?(?:先看|看看|打开|切到|跳到)(.+?)(?:这个)?文件$/);
    if (named) {
      const clean = (x) => x.replace(/[_.-]/g, "");
      const choices = items.filter((t) =>
        [base(t.path), base(t.path).replace(/\.[^.]*$/, "")].some(
          (x) => clean(norm(x)) === clean(named[1]),
        ),
      );
      if (choices.length === 1) {
        jump(choices[0].i);
        return;
      }
      if (choices.length > 1) return "有多个同名文件，请指定完整文件名。";
    }
    const file = v.match(
      /^(?:(?:我们)?先看|打开|切到|跳到)(?:文件)?(.+?\.[a-z0-9]+)(?:第(\d+)行)?$/,
    );
    const navigate = async (path, n) => {
      const all =
        paths ||
        (items.some((x) => x.path === path) ? [] : await api.repo(data.now, { op: "list" }));
      if (!live()) return;
      const rows = Array.from(new Set([...files.map((x) => x.path), ...all]));
      const matches = rows.includes(path)
        ? [path]
        : rows.filter((x) => norm(x) === norm(path) || norm(base(x)) === norm(path));
      if (matches.length !== 1 || !Number.isSafeInteger(n) || n < 1)
        throw Error("无法唯一确认位置，请指定完整路径和行号");
      if (all.length) Paths(all);
      if (matches[0] === f.path) {
        if (n > doc.after.split("\n").length) throw Error("目标行超出文件范围");
        Target({ i: idx, line: n });
      } else move(matches[0], n);
      return matches[0];
    };
    if (file) {
      await navigate(file[1], Number(file[2] || 1));
      return;
    }
    const target = v.match(/^(?:跳到|定位到|查看|找到)(?:函数)?([a-z_][a-z_0-9]*)$/);
    if (target) {
      const hits = doc.after
        .split("\n")
        .flatMap((s, i) => (new RegExp("\\b" + target[1] + "\\b", "i").test(s) ? [i + 1] : []));
      if (hits.length === 1) {
        Target({ i: idx, line: hits[0] });
        return;
      }
    }
    const center = code.current?.manual || journey.point || code.current?.center();
    const n = Number(selected?.[0]?.start || quotes[0]?.start || center?.line || 1),
      side = selected?.[0]?.side || quotes[0]?.side || (center?.old ? "old" : "new");
    const lines = (side === "old" ? doc.before : doc.after).split("\n"),
      start = Math.max(1, n - 10),
      end = Math.min(lines.length, n + 10);
    const snippet = lines
      .slice(start - 1, end)
      .join("\n")
      .slice(0, 3500);
    const refs =
      selected?.length || quotes.length
        ? mergeRefs(selected || [], quotes)
        : [
            {
              file: f.path,
              side,
              start,
              end,
              text: base(f.path) + " · L" + n,
              ref: f.path + ":" + start + "-" + end + " (" + side + ")\n" + snippet,
            },
          ];
    const answer = await send(
      raw +
        "（关注位置 " +
        refs[0].file +
        ":" +
        n +
        "，" +
        (selected?.length || quotes.length
          ? "已选代码"
          : journey.focus.current
            ? "手动定位"
            : "当前视口参考") +
        "）",
      refs,
      false,
      true,
      null,
      live,
    );
    if (answer?.spoken) return answer.spoken;
    if (!live() || !answer) return;
    const m = answer.match(/^定位[：:]\s*`?([^\n`]+?)[：:](\d+)`?\s*$/m);
    let dest = f.path;
    if (m)
      try {
        dest = await navigate(m[1], Number(m[2]));
      } catch {
        journey.explain(answer, n);
        return "未能确认跳转位置。" + answer.replace(m[0], "");
      }
    journey.explain(answer.replace(/^定位[：:].*$/m, ""), m ? Number(m[2]) : n, dest);
    return answer.replace(/^定位[：:].*$/m, "");
  }
  const journey = useJourney({ f, idx, doc, code, Right, now: data.now });
  const timeline = useTimeline({
    idx,
    jump,
    Target,
    Right,
    journey,
    send,
    now: data.now,
    returnToCode: () => Wide(false),
  });
  const refresh = () => {
    if (!tree || lock.current) return;
    if (tree.link) return open(tree, rev);
    const token = version.current;
    list();
    api.ready().then(A);
    if (rev === "work") select(tree);
    else {
      open(tree, rev);
      api
        .history(tree.id)
        .then((h) => {
          if (version.current === token) C(h.items);
        })
        .catch(() => W("提交记录未载入"));
    }
  };
  const numbers = (a) => (
    <span className="numbers">
      <b>+{sum(a, "added")}</b>
      <em>−{sum(a, "removed")}</em>
    </span>
  );
  const fileList = files
    .map((x, i) => ({ ...x, i }))
    .filter((x) => x.path.toLowerCase().includes(query.toLowerCase()));
  effect(() => {
    if (!menu) return;
    const close = () => M(null);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);
  return (
    <main
      onPointerDownCapture={(e) => {
        if (!e.target.closest(".menu")) M(null);
      }}
      onWheelCapture={(e) => {
        if (menu && !e.target.closest(".menu")) M(null);
      }}
    >
      {evidence.overlay}
      <header>
        <strong>
          <GitPullRequest />
          Orca Review
        </strong>
        <span className="host">remote</span>
        <GitBranch />
        <select
          id="project"
          aria-label="切换工作树"
          value={tree?.id || ""}
          disabled={!!thinking || !!tree?.link}
          onChange={(e) => select(trees.find((t) => t.id === e.target.value))}
        >
          {trees.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} / {t.branch}
            </option>
          ))}
        </select>
        <GitCommitHorizontal />
        <select
          id="revision"
          aria-label="选择提交"
          value={rev}
          disabled={!!thinking || !!tree?.link}
          onChange={(e) => open(tree, e.target.value)}
        >
          {tree?.link && rev !== "work" && <option value={rev}>{rev.slice(0, 10)}</option>}
          <option value="work">工作区改动 · 对比 HEAD</option>
          {commits.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id.slice(0, 8)}　{c.subject} · {c.author}
            </option>
          ))}
        </select>
        {commits[0] && (
          <B
            id="latest"
            title={commits[0].subject}
            disabled={!!thinking || commits[0].id === rev}
            onClick={() => open(tree, commits[0].id)}
          >
            最新提交
          </B>
        )}
        <span className="grow" />
        <B title="刷新文件与提交" disabled={!!thinking || busy} onClick={refresh}>
          <RefreshCw className={busy ? "spin" : ""} />
        </B>
        <B title="切换明暗主题" onClick={() => Bg(!dark)}>
          {dark ? <Sun /> : <Moon />}
        </B>
      </header>
      <div className={wide ? "layout readingAnswer" : "layout"}>
        {left && (
          <aside>
            <div className="bar">
              <FolderGit2 />
              <strong>变更文件　{files.length}</strong>
              <span className="grow" />
              {numbers(files)}
            </div>
            <div className="tabs scope">
              <button
                aria-pressed={!repo}
                onClick={() => {
                  Repo(false);
                  S("");
                  Rel(null);
                  if (f?.plain && files.length) jump(0);
                }}
              >
                变更 {files.length}
              </button>
              <button
                disabled={!data.now}
                aria-pressed={repo}
                onClick={() => {
                  S("");
                  loadRepo();
                }}
              >
                完整仓库 {paths?.length || ""}
              </button>
            </div>
            <label>
              <Search />
              <input
                placeholder="筛选文件　/"
                value={query}
                ref={filter}
                onChange={(e) => S(e.target.value)}
              />
            </label>
            {repo ? (
              paths ? (
                <Explorer items={items} query={query} active={f} jump={jump} seen={seen} />
              ) : (
                <nav className="center">
                  {problem || "正在加载 Git 文件…"}
                  {problem && <button onClick={loadRepo}>重试</button>}
                </nav>
              )
            ) : (
              <Tree files={fileList} active={f} query={query} seen={seen} jump={jump} />
            )}
            {rel && (
              <Relations
                key={rel.id}
                result={rel}
                move={move}
                close={() => {
                  seq.current++;
                  Rel(null);
                }}
                back={goBack}
              />
            )}
            {back.length > 0 && (
              <button className="return" onClick={goBack}>
                ← 返回上一位置　Alt + ←
              </button>
            )}
            <footer>
              <div>
                <CheckCheck />
                已审阅 {seen.length} / {files.length}
              </div>
              <progress value={seen.length} max={files.length || 1} />
              <small>J / K 切换文件　 V 标记已阅</small>
            </footer>
          </aside>
        )}
        {left && <Grip side="left" />}
        <Reader
          key={data.now + ":" + idx}
          {...{
            f,
            doc,
            idx,
            total: files.length,
            code,
            jump,
            onMenu,
            onSelection: LiveRefs,
            inspect,
            mark,
            seen: seen.includes(idx),
            wrap,
            Wrap,
            left,
            Left,
            right,
            Right,
            target,
            Target,
            Miss,
            positions,
          }}
          top={
            <>
              {miss && <small>未找到引用行，请核对版本。</small>}
              {warn && <small>{warn}</small>}
            </>
          }
          bottom={
            <span title={commit?.subject}>
              {commit ? commit.subject : tree?.branch} · {data.head?.slice(0, 8)}
            </span>
          }
        >
          {err || doc?.fail ? (
            <div className="center">
              {err || doc.fail}
              <B onClick={refresh}>重新连接</B>
            </div>
          ) : busy || (f && !doc) ? (
            <div className="center">
              <LoaderCircle className="spin" />
              {busy ? "正在连接 remote" : "正在读取文件"}
            </div>
          ) : (
            <div className="center">{doc?.skip || (!f ? "没有变更" : "没有可显示的文本差异")}</div>
          )}
        </Reader>
        {right && <Grip side="right" />}
        <aside className={wide ? "ai wideAnswer" : "ai"} hidden={!right}>
          <div className="bar">
            <MessagesSquare />
            <strong title={ai}>{ai}</strong>
            <small className={ready ? "ok" : ""}>
              {fork?.reconnecting && mode === "caller"
                ? "自动重连中…"
                : !connected && mode === "caller"
                  ? "分支已断开"
                  : ready === null
                    ? "检查中"
                    : ready
                      ? thinking
                        ? "审查中"
                        : "● 就绪"
                      : "未登录"}
            </small>
            <span className="grow" />
            <button
              className="wideControl"
              title={wide ? "返回代码" : "全宽阅读"}
              aria-pressed={wide}
              onClick={() => resizeAnswer(!wide)}
            >
              {wide ? "返回代码" : "全宽阅读"}
            </button>
            <button title="收起对话" onClick={() => Right(false)}>
              <X />
            </button>
          </div>
          <details className="sessionTools">
            <summary>会话与审查选项</summary>
            <div className="routing">
              <B
                className="reviewAll"
                disabled={!ready || !f || !!thinking}
                onClick={() => send(askAll, [], true)}
              >
                {files.length > 24 ? "审查 24 个文件" : "审查整组"}
                <ArrowRight />
              </B>
              <select
                aria-label="回答会话"
                value={mode}
                disabled={!!thinking}
                onChange={(e) => {
                  const m = e.target.value;
                  if (m === "new") previous.current = chat;
                  Mode(m);
                  H(m === "new" ? [] : previous.current);
                  api.route().then((ok) => A(m === "new" || (tree?.link ? ok : true)));
                  V("");
                  U([]);
                }}
              >
                <option value="caller">
                  {tree?.link && !tree.link.desktop
                    ? tree.link.legacy
                      ? "旧版 · 原会话"
                      : "专用 Review 分支"
                    : "本机 Codex"}
                </option>
                <option value="new">单独的 agy 新会话</option>
              </select>
              {tree?.link ? (
                <>
                  {tree.link.desktop ? (
                    <small>本机只读</small>
                  ) : tree.link.legacy ? (
                    <small>新版需重载 MCP</small>
                  ) : (
                    <button
                      disabled={!fork?.child}
                      title={fork?.failure || fork?.child || "主会话本轮完成后自动分叉"}
                      onClick={async () => {
                        await navigator.clipboard.writeText(fork.child);
                        Copied(true);
                        setTimeout(() => Copied(false), 1500);
                      }}
                    >
                      {fork?.failure
                        ? "分叉失败"
                        : fork?.child
                          ? copied
                            ? "已复制"
                            : fork.child.slice(0, 8) + " ⧉"
                          : "准备分支…"}
                    </button>
                  )}
                  <button
                    title={
                      tree.link.desktop
                        ? "结束本次本机审查"
                        : "关闭窗口，把分支 ID 和审查摘录交回主会话"
                    }
                    disabled={!!thinking}
                    onClick={() => api.finish()}
                  >
                    结束审查
                  </button>
                </>
              ) : (
                <small>remote · 只读检索</small>
              )}
            </div>
          </details>
          <Voice
            run={voiceCommand}
            show={() => Right(true)}
            visible={right}
            enabled={!!(ready && f && doc && !doc.skip && !doc.fail)}
            scope={data.now}
            busy={!!thinking}
            last={chat.findLast((x) => x.answer)?.speech}
          />
          <div className="messages" ref={chatBox}>
            {!chat.length && !archive && (
              <div className="intro">
                <strong>从你关心的地方开始</strong>
                <p>
                  选一段代码或点击某一行，按住空格说出你的问题。松开后，AI 会沿着这段代码查找依据。
                </p>
                {tree?.link?.desktop && (
                  <B disabled={archive === false} onClick={previousAnswer}>
                    {archive === false ? "没有同版本的历史回答" : "查看上次回答"}
                    <ArrowRight />
                  </B>
                )}
              </div>
            )}
            {(archive ? [archive, ...chat] : chat).map((x, k) => (
              <div className="turn" key={k}>
                <small>{base(x.file)}</small>
                {x.refs.map((r, i) => (
                  <pre key={i}>{r.text.slice(0, 350)}</pre>
                ))}
                <div className="question">{x.question}</div>
                {x.answer && (
                  <Answer
                    turn={x}
                    preview={evidence.preview}
                    visit={visit}
                    diagram={x.diagram && timeline.forTurn?.(x.diagram)}
                  />
                )}
                {x.fail && (
                  <p>
                    {x.fail}
                    <B
                      disabled={!!thinking}
                      onClick={() => {
                        V(x.question);
                        U(x.refs);
                        input.current.focus();
                      }}
                    >
                      恢复问题
                    </B>
                  </p>
                )}
              </div>
            ))}
            {thinking && (
              <div className="status">
                <LoaderCircle className="spin" />
                {thinking}
              </div>
            )}
          </div>
          <div className="composer">
            <div className={"liveRefs" + (liveRefs.length ? " hasSelection" : "")}>
              <span>当前选区</span>
              {liveRefs.length ? (
                <>
                  <div className="liveRanges">
                    {liveRefs.map((q, i) => (
                      <span key={i} title={q.text.slice(0, 800)}>
                        {rangeName(q)}
                      </span>
                    ))}
                  </div>
                  <button title="固定到本次提问" onClick={() => cite(liveRefs)}>
                    固定
                  </button>
                  <button title="清除当前选区" onClick={() => code.current?.clear()}>
                    <X />
                  </button>
                </>
              ) : (
                <small>单击选中变更段，拖动选取代码</small>
              )}
            </div>
            {!!quotes.length && (
              <div className="refs">
                <small>已固定 {quotes.length}</small>
                {quotes.map((q, i) => (
                  <B
                    key={i}
                    title={"移除引用 · " + q.text.slice(0, 600)}
                    onClick={() => U(quotes.filter((x) => x !== q))}
                  >
                    {rangeName(q)}
                    <X />
                  </B>
                ))}
              </div>
            )}
            <textarea
              ref={input}
              placeholder={quotes.length || liveRefs.length ? "问问这段代码…" : "询问 " + ai + "…"}
              value={text}
              onChange={(e) => V(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
            />
            <div>
              <small>
                {f
                  ? base(f.path) +
                    " · " +
                    (liveRefs.length || quotes.length
                      ? mergeRefs(liveRefs, quotes).length + " 段引用"
                      : "当前文件")
                  : "等待变更"}
              </small>
              <span className="grow" />
              {thinking ? (
                <B
                  title="停止"
                  onClick={() => {
                    lock.current = "stop";
                    api.stop();
                  }}
                >
                  <Square />
                </B>
              ) : (
                <B
                  title="发送"
                  className="primary"
                  disabled={!ready || !f || (!text.trim() && !quotes.length && !liveRefs.length)}
                  onClick={() => send()}
                >
                  <ArrowUp />
                </B>
              )}
            </div>
          </div>
          <small className="hint">按住空格说话　·　松开发送　·　Esc 取消</small>
        </aside>
      </div>
      {menu && (
        <div
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
          className="menu"
          style={{ left: menu.x, top: menu.y }}
        >
          {!menu.symbol && !menu.q && (
            <B
              onClick={() => {
                M(null);
                code.current?.find();
              }}
            >
              <Search />
              查找<small>Ctrl+F</small>
            </B>
          )}
          {menu.symbol && (
            <>
              <B onClick={() => inspect(menu.symbol)}>
                跳转定义<small>F12</small>
              </B>
              <B onClick={() => inspect(menu.symbol, "in")}>
                查看调用关系<small>⇧ F12</small>
              </B>
            </>
          )}
          {menu.q && (
            <>
              <B onClick={() => cite(menu.q)}>
                <MessagesSquare />
                添加到聊天<small>Ctrl+L</small>
              </B>
              <B
                disabled={!!thinking || !ready}
                onClick={() =>
                  send("解释这段代码，指出具体风险和触发条件。", mergeRefs(menu.q, quotes))
                }
              >
                <Code2 />
                直接解释选区
              </B>
              <B
                onClick={() => {
                  navigator.clipboard.writeText(menu.q.map((x) => x.text).join("\n"));
                  M(null);
                }}
              >
                <Copy />
                复制代码
              </B>
            </>
          )}
        </div>
      )}
    </main>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
