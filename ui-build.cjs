const es = require("esbuild"),
  fs = require("fs"),
  p = require("path");
const out = require("path").resolve("review/dist/review");
fs.mkdirSync(out, { recursive: true });
for (const f of [
  "timelines.json",
  "voice.cjs",
  "voice.ps1",
  "repository.cjs",
  "index.html",
  "preload.cjs",
  "main.cjs",
  "package.json",
])
  fs.copyFileSync(
    f === "timelines.json" && fs.existsSync("review/timelines.local.json")
      ? "review/timelines.local.json"
      : "review/" + f,
    p.join(out, f),
  );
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
fs.writeFileSync(p.join(out, "ui.css"), style + fs.readFileSync("review/ui.css", "utf8"));
es.buildSync({
  entryPoints: ["review/ui.jsx"],
  bundle: true,
  minify: true,
  platform: "browser",
  alias: { "@": p.resolve("src/renderer/src") },
  outfile: p.join(out, "ui.js"),
  define: { "process.env.NODE_ENV": '"production"' },
});
