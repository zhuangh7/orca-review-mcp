const es = require("esbuild"),
  fs = require("fs");
const opts = {
  bundle: true,
  logLevel: "warning",
  external: [
    "electron",
    "better-sqlite3",
    "*.node",
    "bufferutil",
    "utf-8-validate",
    "node-pty",
    "keytar",
    "@parcel/watcher",
    "@sentry/electron",
    "@sentry/node",
  ],
  platform: "node",
  plugins: [
    {
      name: "review-chat",
      setup(b) {
        b.onLoad({ filter: /websocket-transport\.ts$/ }, (a) => ({
          loader: "ts",
          contents: fs
            .readFileSync(a.path, "utf8")
            .replace(
              "return method === 'agent.read'",
              "return method.startsWith('agentSession.') || method === 'agent.read'",
            ),
        }));
      },
    },
    {
      name: "no-recent",
      setup(b) {
        b.onLoad({ filter: /runtime-environment-usage-record\.ts$/ }, () => ({
          contents: "export const recordRuntimeEnvironmentUsage=()=>{}",
          loader: "ts",
        }));
      },
    },
  ],
};
es.build({ ...opts, entryPoints: ["review/fork.ts"], outfile: "review/runtime.cjs" }).catch(() =>
  process.exit(1),
);
