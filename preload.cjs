const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("review", {
  local: process.platform === "darwin" && process.argv.includes("--orca-local"),
  onBranch: (cb) => {
    const l = (e, x) => cb(x);
    ipcRenderer.on("review:branch", l);
    return () => ipcRenderer.removeListener("review:branch", l);
  },
  onProgress: (cb) => {
    const listener = (e, s) => cb(s);
    ipcRenderer.on("review:progress", listener);
    return () => ipcRenderer.removeListener("review:progress", listener);
  },
  ...Object.fromEntries(
    [
      "repo",
      "branch",
      "finish",
      "route",
      "recall",
      "recent",
      "trees",
      "history",
      "open",
      "diff",
      "ready",
      "ask",
      "stop",
    ].map((k) => [k, (...args) => ipcRenderer.invoke("review:" + k, ...args)]),
  ),
});
