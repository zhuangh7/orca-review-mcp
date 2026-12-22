import { parseFragment } from "parse5";
import { structureAnswer, splitRefs } from "./answer.mjs";
export const contract = `
【回答格式】仅返回一段语义化 HTML，最外层 <article>，不要 Markdown、代码围栏、JSON 或开场白。若系统要求首行回传路由标记，请保留该行，标记之后只写 HTML。
首段用 p，strong 加粗实际结论，随后说明影响和条件，省略“直接结论”等标签，作为可独立朗读的概述。接下来只补必要证据，按内容选用短标题 h3、列表、表格（thead/tbody/th/td）、pre/code 或 blockquote，不罗列无关信息。位置用 path/to/file.ext:行号 写在对应证据旁。简洁专业，不使用装饰符号。比较用表格。代码中的特殊字符用 HTML 实体转义。禁止脚本、样式、外链、图片、SVG和事件属性。
涉及调用、数据流或分支时优先用一个简短的 figure 配合文字。按需查证仓库调用者和定义，未证实的关系不要画。用 <figure data-kind="调用" data-focus="1"><figcaption>简短标题</figcaption><ol><li data-file="仓库相对路径" data-line="真实行号" data-match="这一行可逐字匹配的源码" data-role="模块" data-from=""><strong>入口</strong> 简述</li><li data-file="仓库相对路径" data-line="真实行号" data-match="源码原文" data-role="模块" data-from="0" data-edge="调用"><strong>处理</strong> 简述</li></ol></figure> 表达关系。节点正文不要重复标注位置，面板会自动添加。每个节点对应一行可查证源码，label 短于7字。data-focus 是焦点节点的0起序号，data-from 是直接前驱的0起序号，多个用逗号分隔，独立节点为空，删除侧用 data-old="true"。图限制6个节点，简单问答无需图。不要嵌套更多图。
`;
const tags = new Set(
  "p strong em b i s del ins mark small h1 h2 h3 h4 h5 h6 details summary table thead tbody tfoot tr td th caption ol ul li blockquote code pre kbd hr br figure figcaption sub sup".split(
    " ",
  ),
);
const drop = new Set(
  "script style svg math iframe object embed audio video canvas template head title noscript form input button textarea select link img".split(
    " ",
  ),
);
const textOf = (n) => (n.type === "text" ? n.value : n.children.map(textOf).join(" "));
const el = (tagName, children, properties = {}) => ({
  type: "element",
  tagName,
  properties,
  children,
});
const txt = (value) => ({ type: "text", value });
export function decodeAnswer(input) {
  const raw = String(input || "")
    .trim()
    .replace(/^```(?:html)?\s*|\s*```$/gi, "")
    .slice(0, 100000);
  const figures = [];
  let count = 0;
  function convert(n, depth = 0) {
    if (depth > 36 || ++count > 7000) return [];
    if (n.nodeName === "#text") return [txt(n.value)];
    const name = n.tagName;
    if (drop.has(name) || (n.namespaceURI && n.namespaceURI !== "http://www.w3.org/1999/xhtml"))
      return [];
    const kids = (n.childNodes || []).flatMap((c) => convert(c, depth + 1));
    if (!tags.has(name)) return kids;
    const attr = Object.fromEntries((n.attrs || []).map((a) => [a.name, a.value]));
    if (name === "figure") figures.push(n);
    const node = el(name, kids);
    if (name === "details" && "open" in attr) node.properties.open = true;
    if (
      name === "li" &&
      attr["data-file"] &&
      /^\d+$/.test(attr["data-line"]) &&
      !splitRefs(textOf(node)).some(
        (r) =>
          r.line === Number(attr["data-line"]) &&
          (r.file === attr["data-file"] || attr["data-file"].endsWith("/" + r.file)),
      )
    )
      kids.push(txt(" " + attr["data-file"] + ":" + attr["data-line"]));
    return [node];
  }
  const tree = { type: "root", children: convert(parseFragment(raw)) };
  const plain = textOf(tree).replace(/\s+/g, " ").trim();
  if (!plain) {
    tree.children = [el("p", [txt("没有可安全显示的正文，请重新提问。")])];
  }
  let graph;
  const fig = figures[0];
  if (fig) {
    const attr = (node, key) => node?.attrs?.find((a) => a.name === "data-" + key)?.value || "";
    const child = (n, tag) => n?.childNodes?.find((c) => c.tagName === tag);
    const content = (n, depth = 0) =>
      !n || depth > 18 || drop.has(n.tagName)
        ? ""
        : n.value ||
          (n.childNodes || [])
            .map((c) => content(c, depth + 1))
            .join("")
            .trim();
    const list = child(fig, "ol") || child(fig, "ul") || fig;
    const steps = list.childNodes
      .filter((n) => n.tagName === "li")
      .slice(0, 6)
      .map((n) => ({
        file: attr(n, "file"),
        line: Number(attr(n, "line")),
        old: attr(n, "old") === "true",
        match: attr(n, "match"),
        role: attr(n, "role"),
        edge: attr(n, "edge"),
        label: content(child(n, "strong")) || content(n).slice(0, 8),
        why: content(n),
        from: attr(n, "from")
          .split(",")
          .map((s) => s.trim())
          .filter((s) => /^\d+$/.test(s))
          .map(Number),
      }));
    if (steps.length)
      graph = {
        steps,
        focus: Number(attr(fig, "focus")),
        kind: attr(fig, "kind"),
        title: content(child(fig, "figcaption")) || "关系图",
      };
  }
  const speech = textOf(tree.children.find((n) => n.tagName === "p") || tree)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 450);
  structureAnswer()(tree);
  return { tree, graph, speech, plain };
}
