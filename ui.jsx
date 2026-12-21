import React, { useState as state, useEffect as effect, useRef as ref, useMemo } from "react";
import { createRoot } from "react-dom/client";
import Markdown from "react-markdown";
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
import { Explorer, Relations, pointAt } from "./explorer";
import { Reader, Tree, Grip } from "./reader";
import { quote, context } from "./diff";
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
    [left, Left] = state(true),
    [query, S] = state(""),
    [seen, K] = state([]),
    [right, Right] = state(true),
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
  function move(file, line) {
    const here = code.current,
      box = here?.getBoundingClientRect(),
      el =
        box && document.elementFromPoint(box.left + 18, box.top + box.height / 2)?.closest(".line");
    Back((b) => [
      ...b.slice(-39),
      { file: f.path, line: Number(el?.dataset.b || el?.dataset.a || 1) },
    ]);
    S("");
    Dest({ file, line });
    loadRepo();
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
      Target({ i, line: destination.line });
    } else Miss(true);
    Dest(null);
  }, [destination, items]);
  async function inspect(point, tab = "def") {
    if (!point || !f) return;
    const { symbol, line, column, text } = point;
    const id = ++seq.current;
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
  async function open(t, r = "work", auto = false) {
    if (!t || lock.current) return;
    const g = ++gen.current;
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
      if (d.files.length) {
        await get(first, d, g);
        if (g !== gen.current) return;
        let i = 0;
        async function preload() {
          while (i < Math.min(12, d.files.length) && g === gen.current) await get(i++, d, g);
        }
        preload();
        preload();
      }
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
    const latest = t.revision === "latest";
    if (!latest) open(t, t.link?.revision || "work", !t.link && !api.local);
    if (t.link) {
      A(true);
      return;
    }
    try {
      const h = await api.history(t.id);
      if (token === version.current) {
        C(h.items);
        if (latest) open(t, h.items[0]?.id || "work");
      }
    } catch (e) {
      if (latest && token === version.current) open(t, "work");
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
    if (chatBox.current) chatBox.current.scrollTop = chatBox.current.scrollHeight;
  }, [chat, thinking]);
  effect(() => {
    if (
      tree?.link ||
      !data.now ||
      mode !== "caller" ||
      !api.recall ||
      !files.length ||
      Object.keys(docs).length !== files.length ||
      chat.length ||
      checked.current === data.now
    )
      return;
    checked.current = data.now;
    const g = gen.current;
    api
      .recall(data.now)
      .then((r) => {
        if (r?.answer && g === gen.current && !lock.current)
          H((a) =>
            a.length
              ? a
              : [
                  {
                    question: askAll,
                    file: "整组变更",
                    answer: r.answer,
                    scope: files.length + " 个文件 · 已核对快照",
                    refs: [],
                  },
                ],
          );
      })
      .catch(() => {});
  }, [docs, data, chat]);
  const locations = (answer) => {
    const out = [];
    for (const m of answer.matchAll(/([\w.-]+\.[\w]+)(?:\s*[:：#]\s*L?|\s+L)(\d+)\b/g)) {
      const i = files.findIndex((f) => base(f.path) === m[1]);
      if (
        i >= 0 &&
        files.filter((f) => base(f.path) === m[1]).length === 1 &&
        !out.some((x) => x.i === i && x.line === +m[2])
      )
        out.push({ i, line: +m[2] });
    }
    return out.slice(0, 10);
  };
  const jump = (i) => {
    if (i < 0 || i >= items.length) return;
    if (code.current?.classList.contains("all")) positions.current[idx] = code.current.scrollTop;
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
      U((a) => [...a, ...q]);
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
  async function send(question = text, refs = quotes, all = false) {
    if (lock.current || !f || !ready) return;
    question = question.trim() || (refs.length ? "解释选中代码的作用、改动原因和潜在风险。" : "");
    if (!question) return;
    Right(true);
    lock.current = true;
    Q("整理变更上下文");
    M(null);
    const row = { ai, question, refs, file: all ? "整组变更" : f.path };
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
        x.answer.slice(0, 2200),
      ]);
    H((a) => [...a, row]);
    if (!all && question !== askAll && question !== "解释这段代码，指出具体风险和触发条件。") {
      V("");
      U([]);
    }
    try {
      const ids = [
        ...new Set([
          idx,
          ...refs.map((p) => items.findIndex((x) => x.path === p.file || x.oldPath === p.file)),
          ...((tree.link || api.local) && !all && mode === "caller" ? [] : files.map((_, i) => i)),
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
            ? "部分上下文 · 最多 " + ids.length + " / " + files.length + " 文件"
            : ids.length + " 个文件的差异";
      const prompt = JSON.stringify({
        scope,
        project: tree.name,
        branch: tree.branch,
        revision: f.plain ? "实时工作树" : commit || "工作区 vs " + data.head,
        files: (api.local && !all ? ids.map((i) => items[i]) : files)
          .map((x) => x.path)
          .join("\n")
          .slice(0, 6500),
        current: row.file,
        previous: all ? [] : history,
        selection: refs.map((x) => x.ref),
        diff: snippets.join("\n").slice(0, 71000),
        question,
      });
      Q(ai + " 正在审查");
      const answer = await api.ask(data.now, prompt, all && !partial, mode);
      H((a) => [...a.slice(0, -1), { ...row, answer, scope }]);
    } catch (e) {
      H((a) => [...a.slice(0, -1), { ...row, fail: error(e) }]);
    } finally {
      lock.current = false;
      Q("");
      if (!all && document.activeElement === document.body) input.current?.focus();
    }
  }
  effect(() => {
    const key = (e) => {
      if (e.key === "F12") {
        e.preventDefault();
        inspect(pointAt(), e.shiftKey ? "in" : "def");
        return;
      }
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.key === "Escape") {
        M(null);
        if (document.activeElement === input.current) code.current?.focus();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        e.preventDefault();
        cite(quote(code.current, f));
        return;
      }
      if (e.target.closest("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "j") jump(idx + 1);
      if (e.key === "k") jump(idx - 1);
      if (e.key === "v") mark();
      if (e.key === "/" && left) {
        e.preventDefault();
        filter.current?.focus();
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  const onMenu = (e) => {
    const q = quote(code.current, f),
      symbol = q?.length ? pointAt() : pointAt(e);
    e.preventDefault();
    if (q || symbol)
      M({
        q,
        symbol,
        x: Math.min(e.clientX, innerWidth - 235),
        y: Math.min(e.clientY, innerHeight - 220),
      });
  };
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
  return (
    <main
      onMouseDown={(e) => {
        if (!e.target.closest(".menu")) M(null);
      }}
    >
      <header>
        <strong>
          <GitPullRequest />
          Orca Review
        </strong>
        <span className="host">{api.local ? "本机" : "remote"}</span>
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
      <div
        onClick={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.target.closest(".line code")) inspect(pointAt(e));
        }}
        className="layout"
        onScrollCapture={() => M(null)}
      >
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
              {busy ? api.local ? "正在读取本地仓库" : "正在连接 remote" : "正在读取文件"}
            </div>
          ) : (
            <div className="center">{doc?.skip || (!f ? "没有变更" : "没有可显示的文本差异")}</div>
          )}
        </Reader>
        {right && <Grip side="right" />}
        <aside className="ai" hidden={!right}>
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
            <B
              className="primary"
              disabled={!ready || !f || !!thinking}
              onClick={() => send(askAll, [], true)}
            >
              {files.length > 24 ? "审查 24 个文件" : "审查整组"}
              <ArrowRight />
            </B>
          </div>
          <div className="routing">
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
                {tree?.link
                  ? tree.link.legacy
                    ? "旧版 · 原会话"
                    : "专用 Review 分支"
                  : "本机 Codex"}
              </option>
              {!api.local && <option value="new">单独的 agy 新会话</option>}
            </select>
            {tree?.link ? (
              <>
                {tree.link.legacy ? (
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
                  title="关闭窗口，把分支 ID 和审查摘录交回主会话"
                  disabled={!!thinking}
                  onClick={() => api.finish()}
                >
                  结束审查
                </button>
              </>
            ) : (
              <small>{api.local ? "提问时发送上下文至 Codex" : "remote · 只读检索"}</small>
            )}
          </div>
          <div className="messages" ref={chatBox}>
            {!chat.length && (
              <div className="intro">
                <strong>从一段代码开始</strong>
                <p>
                  选中文字后右键添加到聊天。直接输入问题时关联当前文件。需要跨文件检查时，可让 AI
                  查找实现和调用方。
                </p>
                {["解释当前文件的核心改动", "哪些边界条件可能出错？", "建议补哪些回归测试？"].map(
                  (t) => (
                    <B key={t} disabled={!ready || !f} onClick={() => send(t)}>
                      {t}
                      <ArrowRight />
                    </B>
                  ),
                )}
              </div>
            )}
            {chat.map((x, k) => (
              <div className="turn" key={k}>
                <small>{base(x.file)}</small>
                {x.refs.map((r, i) => (
                  <pre key={i}>{r.text.slice(0, 350)}</pre>
                ))}
                <div className="question">{x.question}</div>
                {x.answer && (
                  <>
                    <strong>{x.ai || "Codex"}</strong>　<small>{x.scope}</small>
                    <div className="locs">
                      {locations(x.answer).map(({ i, line }) => (
                        <B
                          key={i + ":" + line}
                          onClick={() => {
                            S("");
                            jump(i);
                            Target({ i, line });
                          }}
                        >
                          {base(files[i].path)}:{line}
                          <ArrowRight />
                        </B>
                      ))}
                    </div>
                    <Markdown
                      skipHtml
                      components={{ a: ({ children }) => <span>{children}</span>, img: () => null }}
                    >
                      {x.answer}
                    </Markdown>
                  </>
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
            <div className="refs">
              {quotes.map((q, i) => (
                <B key={i} title={q.text} onClick={() => U(quotes.filter((x) => x !== q))}>
                  {q.side === "old" ? "旧" : "新"} · {base(q.file)}:{q.start}
                  {q.end !== q.start ? "-" + q.end : ""}
                  <X />
                </B>
              ))}
            </div>
            <textarea
              ref={input}
              placeholder={quotes.length ? "问问这段代码…" : "询问 " + ai + "…"}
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
                  ? base(f.path) + " · " + (quotes.length ? quotes.length + " 段引用" : "当前文件")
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
                  disabled={!ready || !f || (!text.trim() && !quotes.length)}
                  onClick={() => send()}
                >
                  <ArrowUp />
                </B>
              )}
            </div>
          </div>
          <small className="hint">只读审查 · 选区附带文件和行号 · Shift+Enter 换行</small>
        </aside>
      </div>
      {menu && (
        <div className="menu" style={{ left: menu.x, top: menu.y }}>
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
                添加到聊天<small>{api.local ? "⌘L" : "Ctrl+L"}</small>
              </B>
              <B
                disabled={!!thinking || !ready}
                onClick={() => send("解释这段代码，指出具体风险和触发条件。", menu.q)}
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
