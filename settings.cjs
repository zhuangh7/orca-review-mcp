// Private settings live in the environment of the local relay, never in the repository.
const env = process.env;
exports.environment = env.REVIEW_ENVIRONMENT || "review-host";
exports.electron = env.REVIEW_ELECTRON || "electron.exe";
exports.remote = (action) => {
  const host = env.REVIEW_SSH_HOST || exports.environment;
  if (!/^[a-zA-Z0-9][\w.-]*$/.test(host)) throw Error("Expected an SSH config alias");
  const dir = env.REVIEW_REMOTE_DIR || ".local/share/orca-review";
  if (!/^[\w./-]+$/.test(dir)) throw Error("Use a POSIX directory without spaces");
  const prefix = env.REVIEW_CONTAINER;
  if (prefix && !/^[a-zA-Z0-9][\w.-]*$/.test(prefix)) throw Error("Invalid container");
  const user = env.REVIEW_CONTAINER_USER;
  if (prefix && (!user || !/^[\w.-]+$/.test(user) || !dir.startsWith("/")))
    throw Error("Container mode needs a user and an absolute path");
  return [
    host,
    (prefix ? "docker exec -i -u " + user + " " + prefix + " " : "") +
      "python3 -B " +
      dir +
      "/" +
      (action === "listen" ? "bridge.py --listen" : "navigate.py"),
  ];
};
