const es = require("esbuild"),
  path = require("path"),
  fs = require("fs");
const out = require("path").resolve("review/dist/review");
fs.mkdirSync(out, { recursive: true });
es.buildSync({
  entryPoints: ["review/tools.cjs"],
  platform: "node",
  bundle: true,
  external: ["./runtime.cjs", "./settings.cjs"],
  outfile: path.join(out, "tools.cjs"),
});
fs.writeFileSync(path.join(out, "node.json"), JSON.stringify(process.execPath));
for (const x of ["agent.cjs", "runtime.cjs", "relay.cjs", "settings.cjs"])
  if (fs.existsSync("review/" + x)) fs.copyFileSync("review/" + x, path.join(out, x));
