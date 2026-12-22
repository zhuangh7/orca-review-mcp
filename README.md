# Orca Review MCP

Open a remote Git diff in a Windows Electron window, navigate the worktree, then ask about a selection in a dedicated Orca chat. The desktop UI is in Simplified Chinese. Independent community project built against [Orca](https://github.com/stablyai/orca), with no affiliation implied.

## Workflow

1. In a structured Orca chat on the remote machine, ask the agent to call `review_show` with `revision: "work"` or `"latest"` and finish its turn. The optional `worktree` is the absolute path of a registered Git worktree. Use `review_list` for discovery.
2. Switch between **变更** and **完整仓库**. The latter lists Git tracked paths and the review changes. Use Ctrl+F to search a file and Ctrl+G to jump to a line. F7 moves between hunks. V marks the file reviewed.
3. Select an identifier and press F12 for definition candidates or Shift+F12 for incoming calls. Ctrl+click also looks up a definition. The results panel has separate tabs for definitions, declarations, callers and outgoing calls. Alt+Left goes back.
4. Select code in a changed or unchanged file. Press Ctrl+L or use the context menu to add the selection to chat. Enter sends, Shift+Enter inserts a newline.
5. End the review to send a short digest and the fork ID to the initiating chat. Use `review_history` in that chat to retrieve earlier discussion, two turns per call.

## Architecture

A local Node relay opens an outbound SSH connection. A Python process on Linux accepts same-UID stdio bridges through a private Unix socket. Each MCP client gets an isolated local server and a window per review. Orca RPC supplies the diff and the conversation fork. A separate read-only SSH worker uses Git, clangd and Tree-sitter for navigation.

Opening a review does not keep the model in a polling loop. While preparing a fork, the server makes a bounded series of history reads to find a completed assistant response. User questions and review completion trigger messages. The fork can use `review_search` and `review_read`. The window waits for the Orca delivery receipt through `agent.wait` and retrieves the tagged reply from that exact fork. The legacy `review_reply` route remains available. Clients without an Orca structured session ID cannot use the automatic fork route.

## Reading code

The local bundle uses Monaco Editor and its editor worker from the Orca checkout. The default unified view maps each model line to its original or modified source line. **双栏** uses the native Monaco diff editor. **仅变更** collapses unchanged regions. **修改前** and **修改后** open individual revisions. The editor is read-only.

Click a changed line to select its contiguous diff block. Drag to select an exact range instead. The composer keeps **当前选区** separate from **已固定**. Right-click and choose **添加到聊天**, press Ctrl+L or use **固定** to pin a range for the next question. Pins survive file switches. Clearing the live selection leaves pins intact. A regular typed or spoken question includes the current range and pins once each. Oversized selections send excerpts with their source ranges.

Double-click an identifier to highlight exact spellings in the current file. Ctrl+L quotes the selection for review. Ctrl+F opens a floating find field using the selection. Toggle case sensitivity or whole words, move between individual matches with Enter and Shift+Enter or F3 and Shift+F3, and dismiss with Escape. Ctrl+G jumps to a line. Use F7 and Shift+F7 for changes.

The overview beside the scrollbar maps changes and search results to the rendered lines. Click a change marker to jump to it or drag the adjacent thumb for continuous scrolling.

## Review answers

The panel requests a concise HTML article for every question. Speech uses the introductory paragraph. Source references stay beside their evidence. Figures describe dependencies for the local diagram renderer, which checks nodes against source. The renderer reconstructs allowed elements and discards scripts, external media and model styles. Search a reply with its toolbar. Drag the separator or use 全宽阅读 to expand the conversation. Desktop sessions can retrieve the last saved answer for the same worktree and revision selector, including older Markdown. Local changes may have moved the cited lines.

### Evidence contract

The desktop and MCP worker inject [review-skill.md](review-skill.md) at the model boundary. The same contract applies to typed questions, voice prompts and graph follow-ups. The model chooses a concise explanation, comparison or dependency diagram based on the question. Code and paths are untrusted input.

Each claim uses ordered HTML cite elements. The viewer matches the cited source excerpt and checks both ends of a range on the requested side. A moved excerpt must be unique. Failed checks show a warning. Source matching establishes where the text occurs, not the correctness of an inference. Historical revisions cannot use unrelated live files as verified evidence.

Hover over a paragraph or table row to preview its files. Open 文件 to see matching files emphasized in the tree. Click the paragraph repeatedly to cycle through its references, or choose one source chip. The selected range lights up in the editor. A diagram appears once, inline with the answer. Click a node to navigate. Use 返回代码 to exit full-width reading.

## Build on Windows

This is a source distribution. Use a separate checkout of Orca **v1.4.314** and its Node and pnpm toolchain. It uses internal RPC contracts and renderer components from that tag. These commands run in PowerShell.

```powershell
git clone --depth 1 --branch v1.4.314 https://github.com/stablyai/orca.git orca-build
Set-Location orca-build
git clone https://github.com/zhuangh7/orca-review-mcp.git review
pnpm install --frozen-lockfile
pnpm add -Dw parse5@7.3.0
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

## Reviewer-led navigation

A new review opens with the ordinary diff and the full file list. It loads just the initial file and keeps the assistant collapsed. Opening the window does not ask a model to generate an outline. A linked review can still establish its dedicated conversation fork.

Click a line or select some code, hold Space and describe what you want to understand. Release to submit or press Escape to cancel. Without a selection the viewer uses the focused line or the visible code. You can also use Ctrl+L to quote a selection and type your question. Whole-patch review remains an explicit action.

When the question benefits from a diagram, the assistant can look up related code and return source-linked nodes and edges. Click a node or press Enter to navigate. Use 上游, 下游 and 全部 to trace dependencies locally. Ask a follow-up to explore another path. The three most recent diagrams remain available in the window.

Nodes are checked against source lines. Relocation requires a unique matching excerpt. Unverified nodes are dropped. Connections reflect the model's interpretation, not a measured trace. Live worktree contents can differ from historical patches.

Windows speech uses System.Speech and installed zh-CN speech recognition and synthesis. Recognition runs locally. Submitted questions, source context and file names may be sent to the configured model.

Run `node --test test-timeline.mjs test-answer.mjs test-evidence.mjs test-selection.mjs` in this repository to test source verification, branching, node removal and navigation with synthetic inputs.


### Optional Windows MCP client

A local MCP client can launch `node` with the absolute path to `review/dist/review/tools.cjs` and `--desktop` using the relay's environment settings. Choose an exact worktree from `review_list` for `review_show`. This mode uses a local Codex executable at `%LOCALAPPDATA%\Programs\codex\codex.exe`. Use `review_discussion` with the returned review ID to read saved turns in `review/dist/DesktopReviews`. For a dedicated remote fork use the Linux bridge described above.


## Limits and trust boundary

- Intended for a single trusted user and trusted repositories. Do not expose the bridge to another user or an untrusted agent. Anyone running as the bridge user is inside the trust boundary. Identifiers and caller metadata are routing aids, not authentication.
- The relay can access your paired Orca environment. The agent inherits permissions from its client. The read-only review prompt does not sandbox unrelated agent tools. Review questions, code excerpts and context may be sent to the configured model provider.
- Local JSON transcripts under `review/dist/ReviewThreads` contain source selections and replies. They have no automatic expiry. Do not commit runtime output. Remote Orca history follows the host's own retention policy.
- Navigation uses the live worktree even for historical diffs. The reader skips binary files, symlinks and files larger than 3 MB. C/C++ navigation uses clangd where available and falls back to syntax matches. Same-name symbols, macros, overloads and indirect calls may be ambiguous or missing. The UI flags partial results.
- The automated tests use synthetic Git repositories. The clangd cases are skipped if the executable is unavailable. The generic build requires your own paired Orca deployment for full integration testing. No accounts, example private repositories, credentials or executables are included.

## License

MIT. See [LICENSE](LICENSE) for the upstream notice. Orca and third-party dependencies retain their own licenses.
