const es = require("esbuild"),
  fs = require("fs"),
  p = require("path");
const out = require("path").resolve("review/dist/review");
fs.mkdirSync(out, { recursive: true });
for (const f of [
  "voice.cjs",
  "voice.ps1",
  "repository.cjs",
  "review-skill.md",
  "index.html",
  "preload.cjs",
  "main.cjs",
  "package.json",
])
  fs.copyFileSync("review/" + f, p.join(out, f));
const css = fs.readFileSync("src/renderer/src/assets/main.css", "utf8");
let style = "";
for (const i of [0, 1]) {
  style += i ? ".dark{" : ":root{";
  for (const n of [
    "foreground",
    "background",
    "muted",
    "muted-foreground",
    "accent",
    "card",
    "sidebar",
    "border",
    "ring",
    "primary",
    "primary-foreground",
    "git-decoration-added",
    "git-decoration-deleted",
    "git-decoration-modified",
    "popover",
  ]) {
    const matches = css.match(new RegExp("^  --" + n + ": [^;]+;", "gm"));
    style += matches[i] || matches[0];
  }
  style += "}\n";
}

const base = "monaco-editor/esm/vs";
const langs = base + "/basic-languages";
const dir = p.dirname(require.resolve(langs + "/_.contribution.js"));
const imports = fs
  .readdirSync(dir)
  .filter((k) => fs.existsSync(p.join(dir, k, k + ".contribution.js")))
  .map((k) => "import '" + langs + "/" + k + "/" + k + ".contribution.js'")
  .join("\n");
const opts = {
  bundle: true,
  minify: true,
  platform: "browser",
  target: "chrome140",
  define: { "process.env.NODE_ENV": '"production"' },
};
es.buildSync({
  ...opts,
  entryPoints: [require.resolve(base + "/editor/editor.worker.js")],
  outfile: p.join(out, "editor.worker.js"),
});
es.buildSync({
  ...opts,
  stdin: { contents: imports + "\nimport './review/ui.jsx'", resolveDir: process.cwd() },
  alias: { "@": p.resolve("src/renderer/src") },
  loader: { ".ttf": "file" },
  assetNames: "[name]-[hash]",
  outfile: p.join(out, "app.js"),
});
const panel = fs.readFileSync("review/ui.css", "utf8");
const globalTokens = fs.readFileSync("review/theme.css", "utf8");
fs.writeFileSync(
  p.join(out, "ui.css"),
  style +
    globalTokens +
    "\n@scope (html) to (.monacoHost > *) {\n" +
    panel +
    "\n" +
    fs.readFileSync("review/answer.css", "utf8") +
    "\n}\n" +
    fs.readFileSync("review/monaco.css", "utf8"),
);
