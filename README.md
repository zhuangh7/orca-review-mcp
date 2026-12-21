# Orca Review MCP

Review Git diffs, browse files and ask questions about selected code in a Simplified Chinese desktop UI. Choose the setup that matches your worktree.

| Mode | Where the code lives | How to start |
| --- | --- | --- |
| [macOS local review](#macos-local-review) | On your Mac | Open Electron directly or call `review_show` from the Codex workspace in the ChatGPT app. |
| [Windows and Linux workflow](#windows-and-linux-workflow) | On a remote Linux host | Connect the Windows Electron viewer to a paired [Orca](https://github.com/stablyai/orca) environment over SSH. |

This is an independent community project with no affiliation implied.

## macOS local review

### 安装与启动

独立模式复用中文审阅窗口和代码导航，无需 Windows、SSH 或 Orca 服务。安装 Node.js、Git、uv 和 ChatGPT App，确认 Codex 已登录。以下步骤在 Apple Silicon Mac 上验证过。把示例路径替换为受信任的 Git 仓库根目录，在本项目根目录执行。

```sh
repo="/absolute/path/to/repo"
cd mac
npm ci
node node_modules/electron/install.js
uv venv --python 3.12
uv pip install -r ../requirements.txt
npm run build
npm test
npm start -- "$repo"
```

### 接入 ChatGPT App 的 Codex 工作区

关闭测试窗口后，在同一终端的 `mac` 目录中注册本地 stdio 服务。可在命令末尾追加其他受信任的 Git 仓库根目录。第一个仓库为默认项目。

```sh
codex mcp add orca_review -- "$(command -v node)" "$PWD/server.cjs" "$repo"
codex mcp get orca_review
```

重新加载 Codex 的 MCP 连接或重启应用后，在 Codex 工作区请求调用 `review_list` 或 `review_show`。后者接受返回的绝对路径 `worktree` 和 `revision`（默认 `work`，也可指定 `latest`）。用 `codex mcp remove orca_review` 取消注册。

在 Codex 工作区试试“用 Orca 打开当前仓库的工作区改动”或“用 Orca 审阅最新提交”。关闭窗口后可以再次调用 `review_show`，无需手动启动后台服务。如果没有看到工具，运行 `codex mcp get orca_review` 检查 Node、服务脚本和仓库的绝对路径。

### 审阅范围与隐私

工作区对比 HEAD，包含未被忽略的未跟踪文件。提交视图对比第一父提交。完整仓库和符号导航读取当前工作树。文本上限为 3 MB。按 ⌘F 搜索，⌘G 跳行，⌘L 引用选区。

点击提问或整组审查会把问题及代码上下文发给已登录的 Codex，独立的只读 Codex 进程也可以检索本机文件。请先检查敏感内容。对话不会同步回发起窗口，不提供远程版的会话分叉和历史工具。可用 REVIEW_CODEX 环境变量指定 CLI 位置。

## Windows and Linux workflow

1. In a structured Orca chat on the remote machine, ask the agent to call `review_show` with `revision: "work"` or `"latest"` and finish its turn. The optional `worktree` is the absolute path of a registered Git worktree. Use `review_list` for discovery.
2. Switch between **变更** and **完整仓库**. The latter lists Git tracked paths and the review changes. Use Ctrl+F to search a file and Ctrl+G to jump to a line. F7 moves between hunks. V marks the file reviewed.
3. Select an identifier and press F12 for definition candidates or Shift+F12 for incoming calls. Ctrl+click also looks up a definition. The results panel has separate tabs for definitions, declarations, callers and outgoing calls. Alt+Left goes back.
4. Select code in a changed or unchanged file. Press Ctrl+L or use the context menu to add the selection to chat. Enter sends, Shift+Enter inserts a newline.
5. End the review to send a short digest and the fork ID to the initiating chat. Use `review_history` in that chat to retrieve earlier discussion, two turns per call.

## Remote architecture

A local Node relay opens an outbound SSH connection. A Python process on Linux accepts same-UID stdio bridges through a private Unix socket. Each MCP client gets an isolated local server and a window per review. Orca RPC supplies the diff and the conversation fork. A separate read-only SSH worker uses Git, clangd and Tree-sitter for navigation.

Opening a review does not keep the model in a polling loop. While preparing a fork, the server makes a bounded series of history reads to find a completed assistant response. User questions and review completion trigger messages. The fork can use `review_search` and `review_read`. The window waits for the Orca delivery receipt through `agent.wait` and retrieves the tagged reply from that exact fork. The legacy `review_reply` route remains available. Clients without an Orca structured session ID cannot use the automatic fork route.

## Build on Windows

This is a source distribution. Use a separate checkout of Orca **v1.4.314** and its Node and pnpm toolchain. It uses internal RPC contracts and renderer components from that tag. These commands run in PowerShell.

```powershell
git clone --depth 1 --branch v1.4.314 https://github.com/stablyai/orca.git orca-build
Set-Location orca-build
git clone https://github.com/zhuangh7/orca-review-mcp.git review
pnpm install --frozen-lockfile
node review/build.cjs
node review/mcp-build.cjs
node review/ui-build.cjs
```

The build writes to `review/dist/review` and does not replace the Orca application. Use a working Electron 45 executable. The Orca desktop must already be paired with your Linux Orca host. Its saved environment label and the SSH config alias may differ.

## Reconnection

An interactive Electron window runs independently of the MCP client that opened it. A window-owned worker keeps the original fork ID and a local transcript. If the worker exits, its replacement checks the review, parent, child, worktree, revision and provider before restoring the conversation. During a relay outage the panel shows 自动重连中. You can submit one question during the outage and keep reading the diff. A pending question has a ten-minute deadline. When delivery is uncertain, the worker searches for the matching turn instead of submitting it again. Recovery uses bounded history reads and never asks the model to poll.

The Linux stdio bridge reconnects to the relay socket, repeats initialization and resumes read requests. A window launch with uncertain delivery returns an error instead of opening a duplicate. Run `python3 -B -m unittest test_bridge` on Linux to test the replay policy in an isolated socket.

Update both the local build and remote `bridge.py`. Processes already running old code keep that version until their next launch. This feature covers transport and worker interruptions while the review window remains open. It does not reopen a closed window or recreate a deleted fork. If the host cannot confirm identity, the worker will not substitute another session.

## Remote setup

Run these commands from this project's source directory on Linux as the same user as the agent. Use Python 3.11 with pip, and Git on PATH. The SSH login and the remote agent must see the same absolute worktree paths and support Unix sockets.

```sh
mkdir -p "$HOME/.local/share/orca-review"
chmod 700 "$HOME/.local/share/orca-review"
cp bridge.py navigate.py semantic.py requirements.txt test_navigation.py test_semantic.py "$HOME/.local/share/orca-review/"
cd "$HOME/.local/share/orca-review"
python3 -m pip install --target syntax -r requirements.txt
python3 -B -m unittest -v test_navigation test_semantic
```

## Start the relay

Use your own environment name, trusted SSH alias and Electron path. Verify the host key and set up noninteractive SSH first. Run from the Windows build directory.

```powershell
$env:REVIEW_ENVIRONMENT = "review-host"
$env:REVIEW_SSH_HOST = "review-host"
$env:REVIEW_ELECTRON = (Resolve-Path "node_modules/electron/dist/electron.exe").Path
node review/dist/review/relay.cjs
```

Leave the relay running. Check `review/dist/Relay/status.json` for the connection state. Stop it with Ctrl+C. Optional Docker settings are `REVIEW_CONTAINER`, `REVIEW_CONTAINER_USER`, and an absolute `REVIEW_REMOTE_DIR` inside the container. Use a non-root user. For a plain host, the default remote directory is relative to the SSH login directory. Paths for the worker may not contain spaces.

Add the following stdio entry to the **remote** agent's MCP configuration. Replace the path with the actual absolute path. Restart only the MCP connection when changing its configuration.

```json
{
  "mcpServers": {
    "orca_review": {
      "command": "python3",
      "args": ["-B", "/absolute/path/to/orca-review/bridge.py"]
    }
  }
}
```

## Semantic navigation with clangd

Install clangd on the remote Linux host, in the same execution environment as the Python worker. This implementation has been exercised with clangd 23.1.0. Put the binary on the worker PATH, set REVIEW_CLANGD in the remote worker environment, or install the complete LLVM distribution under `semantic/current/` alongside `navigate.py` so that `semantic/current/bin/clangd` can find its resource headers.

Provide a compilation database for the exact Git worktree you are browsing. The worker looks for `compile_commands.json` in the worktree root or its `build/` directory. For a trusted CMake project, one option is:

```sh
cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
```

Include your normal build options, generated headers and dependencies. To keep build files entirely outside the repository, copy your database to the private per-root directory printed by the following command from the remote worker installation:

```sh
python3 -B -c 'import semantic,sys; from pathlib import Path; print(semantic.database(Path(sys.argv[1]).resolve()))' /absolute/path/to/worktree
```

Reopen the review after changing build settings. Keep compilation databases private and use only trusted projects. A compilation database contains local paths and may include sensitive flags. clangd processes build inputs and reads headers beyond the tracked file list. Config-file loading and clang-tidy are disabled. The worker does not enable external query drivers. The background index uses two workers and keeps its database and shards outside the worktree.

For live code, the panel sends the file, selected token, line and UTF-16 column. The worker verifies the line before querying definitions, declarations, references, hover and both call hierarchy directions. A macro can show the definition and expansion for the selected configuration. For function pointer fields, the UI separates assignment sites, indirect calls and same-name syntax candidates outside the compile target. Those candidates do not establish runtime targets. No whole-program points-to analysis is performed. Some compiler versions omit outgoing call ranges or provide incomplete results while indexing.

The UI distinguishes an exact compilation database entry from inferred arguments. It flags incomplete results, including diagnostics, external files, the 600-reference cap and background indexing. A header can use inferred flags. If the symbol is in a removed line or historical diff, the viewer uses live syntax candidates without automatic navigation. If clangd is unavailable, the syntax fallback still works. The syntax scanner is bounded to 80 matching files and 500 results; the separate unbuilt pointer scan visits up to 32 files.

## Limits and trust boundary

- Intended for a single trusted user and trusted repositories. Do not expose the bridge to another user or an untrusted agent. Anyone running as the bridge user is inside the trust boundary. Identifiers and caller metadata are routing aids, not authentication.
- The relay can access your paired Orca environment. The agent inherits permissions from its client. The read-only review prompt does not sandbox unrelated agent tools. Review questions, code excerpts and context may be sent to the configured model provider.
- Local JSON transcripts under `review/dist/ReviewThreads` contain source selections and replies. They have no automatic expiry. Do not commit runtime output. Remote Orca history follows the host's own retention policy.
- Navigation uses the live worktree even for historical diffs. The reader skips binary files, symlinks and files larger than 3 MB. C/C++ navigation uses clangd where available and falls back to syntax matches. Same-name symbols, macros, overloads and indirect calls may be ambiguous or missing. The UI flags partial results.
- The automated tests use synthetic Git repositories. The clangd cases are skipped if the executable is unavailable. The generic build requires your own paired Orca deployment for full integration testing. No accounts, example private repositories, credentials or executables are included.

## License

MIT. See [LICENSE](LICENSE) for the upstream notice. Orca and third-party dependencies retain their own licenses.
