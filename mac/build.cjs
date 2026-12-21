const path = require("node:path"),
  fs = require("node:fs");
process.chdir(__dirname);
fs.mkdirSync("dist", { recursive: true });
fs.copyFileSync("../index.html", "dist/index.html");
fs.writeFileSync(
  "dist/ui.css",
  fs.readFileSync("theme.css", "utf8") + fs.readFileSync("../ui.css", "utf8"),
);
require("esbuild").build({
  entryPoints: ["../ui.jsx"],
  bundle: true,
  nodePaths: [path.resolve("node_modules")],
  plugins: [
    {
      name: "local-ui",
      setup(build) {
        build.onResolve(
          { filter: /components.*(button|selection-copy)$/ },
          () => ({ path: path.resolve("compat.jsx") }),
        );
      },
    },
  ],
  outfile: "dist/ui.js",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
