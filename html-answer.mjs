import { parseFragment } from "parse5";
import { structureAnswer, splitRefs } from "./answer.mjs";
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
  const figures = [],
    citations = [];
  let count = 0;
  function convert(n, depth = 0) {
    if (depth > 36 || ++count > 7000) return [];
    if (n.nodeName === "#text") return [txt(n.value)];
    const name = n.tagName;
    if (drop.has(name) || (n.namespaceURI && n.namespaceURI !== "http://www.w3.org/1999/xhtml"))
      return [];
    const kids = (n.childNodes || []).flatMap((c) => convert(c, depth + 1));

    const attr = Object.fromEntries((n.attrs || []).map((a) => [a.name, a.value]));
    if (name === "cite") {
      const id = citations.length;
      citations.push({
        id,
        file: attr["data-file"],
        line: Number(attr["data-line"]),
        end: Number(attr["data-end"] || 0),
        old: attr["data-old"] === "true",
        match: attr["data-match"],
        last: attr["data-last"],
      });
      return [el("review-evidence", [], { id })];
    }
    if (!tags.has(name)) return kids;
    if (name === "figure") figures.push(n);
    const node = el(name, kids);
    if (name === "p" && attr["data-status"] === "unknown")
      node.properties["data-status"] = "unknown";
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
  return { tree, graph, speech, plain, citations };
}
