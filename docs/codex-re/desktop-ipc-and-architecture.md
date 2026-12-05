# Codex Desktop 26.1123 (Windows): architecture, IPC, app-server protocol, sessions, sandbox, skills, plugins, MCP

Static analysis only; nothing was executed. Paths are relative to the extracted trees in `D:/gptulternative/scratch/codex-re/` (`app/` = `app.asar`, `webview/` = `webview.asar`) or to the install root `C:/Program Files/WindowsApps/OpenAI.Codex_26.1123.13983.0_x64__2p2nqsd0c76g0/app/resources/` (`res/`). Legend: **[O]** observed in code/data, **[I]** inferred, **[D]** design choice for codic. CLI-side details (turn loop, tool schemas, config.toml keys) are in the existing `cli-*.md` files and are not repeated.

## 1. Process topology

```
ChatGPT.exe (Owl/Chromium 158 shell, Electron-compatible API)
 ├─ main JS: app/.vite/build/early-bootstrap.js  (+ chunks early-bootstrap-*.js)
 │    ├─ app-server-host.js   (utility: owns app-server connections, sqlite catalog, MCP-apps)
 │    ├─ worker.js            (git worker: worktrees, diffs, review, GitHub requests)
 │    ├─ sqlite-writer.js, thread-catalog-entry-worker.js, chat-search-worker.js,
 │    │  process-telemetry-worker.js, visualize-cache-worker.js
 │    └─ spawns: res/codex.exe app-server  (stdio JSON-RPC, one per host)
 │            └─ codex-command-runner.exe / codex-code-mode-host.exe / sandbox service
 ├─ renderer(s): app://-/index.html (webview.asar), preload.js
 ├─ browser sidebar webviews: browser-page-preload.js; MCP-app sandbox: sandbox-preload.js
 └─ CodexSandboxService.OpenAI.Codex (Windows service, LocalSystem, auto start)
```

[O] `package.json` main = `.vite/build/early-bootstrap.js`; dependencies include `app-server-manager`, `app-server-types`, `git-worker`, `protocol`, `better-sqlite3`, `node-pty`, `capnweb`, `vscode-jsonrpc`, `smol-toml`, `ssh-config`, `yjs`, `effect`, `zod`. Native modules: `better_sqlite3.node`, `node-pty` (`conpty.node`, `pty.node`, `winpty`), `node-hid`, `serialport` (Codex Micro keypad), `res/native/{windows-account,windows-updater,shared-texture,hid-topology-watcher,remote-control-device-key,computer-use-app-icons}.node`, `dictation-ducking.exe`.

Renderer loading [O, `early-bootstrap.js`]: custom privileged scheme `app` (`standard, secure, stream, supportFetchAPI, codeCache`), origin `app://-`, files `index.html` and `detached-window.html`, path traversal rejected. A second privileged scheme (`p.cSM`, allows service workers) exists; its name is minified [unknown]. `codex-sandbox://` serves MCP-app / widget sandboxes (`*.web-sandbox.oaiusercontent.com` in CSP).

## 2. Preload bridge (`app/.vite/build/preload.js`) [O]

Exposed globals: `window.codexWindowType = "electron"` and `window.electronBridge` with:

| member | transport |
|---|---|
| `sendMessageFromView(msg)` | `ipcRenderer.invoke("codex_desktop:message-from-view", msg)` (acknowledged sender when available) |
| `getPathForFile(file)` | `webUtils.getPathForFile` |
| `startFileDrag`, `startLinkDrag` | `sendSync("codex_desktop:start-file-drag")`, `send("codex_desktop:start-link-drag")` |
| `connectGitWorker(x)` | `invoke("codex_desktop:connect-git-worker")`; port arrives on `codex_desktop:git-worker-port` and is re-posted to the window |
| `sendWorkerMessageFromView(id,msg)` / `subscribeToWorkerMessages(id,cb)` | `invoke("codex_desktop:worker:<id>:from-view")` / `on("codex_desktop:worker:<id>:for-view")` |
| `showContextMenu(a,b)` | `invoke("codex_desktop:show-context-menu")` |
| `getFastModeRolloutMetrics` | `invoke("codex_desktop:get-fast-mode-rollout-metrics")` |
| `getInitialSidebarBootstrap()` | `sendSync("codex_desktop:get-initial-sidebar-bootstrap")` |
| `finishStartupScreen()` | `send("startup-screen-dismissed")` |
| `acknowledgeChunkedMessage(id,seq)` | `send("codex_desktop:chunked-message-ack")` |
| theme / reduced motion / opaque surface | initial values from `sendSync("codex_desktop:get-initial-window-appearance")`; updates on `codex_desktop:system-theme-variant-updated` |
| `getSentryInitOptions`, `getAppSessionId`, `getBuildFlavor`, `getDesktopUserAgent` | from `sendSync("codex_desktop:get-preload-bootstrap-info")`; UA = `Codex Desktop/<ver> (Windows NT 10.0; x64)` |
| `triggerSentryTestError` | `invoke("codex_desktop:trigger-sentry-test")` |

Main → renderer:
- `codex_desktop:message-for-view` → re-dispatched as a `window` `MessageEvent` (so the React app listens with `window.addEventListener("message")`).
- `codex_desktop:app-server-window-port`: a `MessagePort` carrying app-server traffic; messages may be chunked with marker `codex-host-chunked-message-v1` (`start` / `chunk` with JSON token stream / `end`, each acked with `{transferId, sequence}`). The renderer signals `codex_desktop:app-server-window-ready` first.
- `codex_desktop:startup-progress` (status text on the loader), `codex_desktop:mcp-app-sandbox-host-message`, `codex_desktop:remote-hosted-pip-video-frame` (WebCodecs decode for remote picture-in-picture).
- Window → main port handoffs via `window.postMessage`: `connect-app-host`, `codex_desktop:connect-app-server-manager` (`{hostId, generation}` + port), `codex-shared-texture-create`.

Complete main-side channel list (31, `ipc_main.txt`): app-server-window-port, app-server-window-ready, browser-page-event, browser-sidebar-runtime-message, check-for-updates, chunked-message-ack, connect-app-host, connect-app-server-manager, connect-git-worker, get-browser-annotation-api-policy, get-browser-webmcp-policy, get-fast-mode-rollout-metrics, get-initial-sidebar-bootstrap, get-initial-window-appearance, get-preload-bootstrap-info, git-worker-port, mcp-app-sandbox-guest-message, mcp-app-sandbox-host-message, message-for-view, message-from-view, network-online, read-dragged-image, remote-hosted-pip-video-frame, show-context-menu, start-file-drag, start-link-drag, startup-progress, system-theme-variant-updated, take-initial-switch-status, trigger-sentry-test, worker:* (all prefixed `codex_desktop:`).

## 3. View ↔ main message types [O names, I semantics]

`message-from-view` / `message-for-view` carry `{type: "<kebab-name>", ...}`. 487 distinct type literals appear in the main chunk `early-bootstrap-916-*.js` (full list in scratch `main_types.txt`). Groups relevant to a clone:

- App-server bridge: `codex-app-server-connection-changed`, `codex-app-server-initialized`, `codex-app-server-fatal-error`, `codex-app-server-restart`, `request-app-server-state`, `mcp-request`, `mcp-response`, `mcp-notification`, `mcp-request-abandon`, `mcp-request-delivery`, `window-app-server-active-changed`, `host-disconnected`.
- State: `persisted-atom-sync`, `persisted-atom-sync-request`, `persisted-atom-update`, `persisted-atom-updated`, `persisted-atom-reset`, `global-state-updated`, `pinned-threads-updated`, `thread-project-memberships-updated`, `electron-desktop-features-changed`.
- Navigation/commands from menu or shortcuts: `new-chat`, `new-projectless-task`, `navigate-to-route`, `navigate-back`, `navigate-forward`, `show-settings`, `open-keyboard-shortcuts`, `toggle-sidebar`, `toggle-diff-panel`, `toggle-browser-panel`, `focus-composer`, `find-in-thread`, `find-next-in-thread`, `archive-thread`, `unarchive-thread`, `rename-thread`, `toggle-thread-pin`, `open-config-toml`, `open-in-new-window`, `open-in-main-window`, `copy-deeplink`, `copy-working-directory`, `quit-app`, `set-zoom-percent`, `step-zoom`, `reset-zoom`.
- Workspace roots: `electron-add-new-workspace-root-option`, `electron-pick-workspace-root-option`, `workspace-root-option-picked/added/add-canceled`, `workspace-root-options-updated`, `electron-onboarding-skip-workspace`.
- Window: `electron-window-focus-changed`, `electron-window-fullscreen-changed`, `electron-window-zoom-changed`, `electron-set-badge-count`, `electron-set-window-mode`, `power-save-blocker-set`, `tray-menu-threads-changed`.
- Feature islands: browser sidebar (~90 `browser-sidebar-*`), avatar overlay (`avatar-overlay-*`), global dictation (`global-dictation-*`), Codex Micro (`codex-micro-*`), realtime voice, computer use, remote-hosted PiP, inbox/automations.
- Git worker requests (`worker.js`, 129 types): `create-worktree`, `delete-worktree`, `list-worktrees`, `restore-worktree`, `apply-patch`, `apply-changes`, `review-diff`, `review-patch`, `review-summary`, `branch-diff-stats`, `checkout-branch`, `create-branch`, `current-branch`, `default-branch`, `recent-branches`, `search-branches`, `status-summary`, `commit-message-diff`, `github-request`, `request-reviewers`, `mark-ready`, `toggle-auto-merge`, `move-thread-to-worktree`, `move-thread-to-local`, `turn-diff-capture-start/complete`, `subscribe-repo-watch`, `git-repo-changed`, `blame-file`, `open-in`, `load-target-icon`, `worktree-shell-environment`.

## 4. App-server protocol (desktop ↔ `codex app-server`) [O]

Launch [O, `app-server-host.js` @~416k–425k]:
- Binary: `res/codex.exe` (or `CODEX_CLI_PATH` / `CODEX_APP_RUNTIME_CLI_PATH` override, or `hostConfig.codex_cli_command`).
- Args: `-c features.code_mode_host=true app-server --analytics-default-enabled`, plus `-c chatgpt_base_url=…` / `-c openai_base_url=…` when `CODEX_APP_SERVER_CHATGPT_BASE_URL` / `CODEX_APP_SERVER_OPENAI_BASE_URL` are set.
- Env: `LOG_FORMAT=json`, `RUST_LOG` default `warn`, `CODEX_INTERNAL_ORIGINATOR_OVERRIDE="Codex Desktop"`; removes `CODEX_ELECTRON_USER_DATA_PATH`. Transport `stdio` (newline JSON). On non-Windows an optional daemon over a unix socket `app-server-control.sock` speaking websocket (`ws://localhost/rpc`) when `CODEX_APP_SERVER_USE_LOCAL_DAEMON=1`. WSL hosts run the CLI inside the distro with `CODEX_SQLITE_HOME="$HOME/.codex/sqlite"`.
- Reconnect backoff steps `[100,250,500,1000,2500,5000]` ms.

Handshake [O, @~1472k]:
```json
{"id":…, "method":"initialize", "params":{
  "clientInfo": {…},
  "capabilities": {
    "explicitGatewayOauth": true (local host only),
    "experimentalApi": true,
    "extensions": {"io.modelcontextprotocol/ui": {"mimeTypes": [...]}, "openai/elicitation": {"form": {}}},
    "mcpServerOpenaiFormElicitation": bool,
    "requestAttestation": bool,
    "optOutNotificationMethods": [..., "turn/diff/updated"]}}}
```
followed by notification `initialized`. The LaTeX preview client shows the minimal form: `clientInfo {name:"codex_latex_preview", title:null, version:"1"}`, `capabilities {experimentalApi:true, requestAttestation:false}`.

Client → server requests used by the renderer (119, `web_methods.txt`):
- thread: `thread/start, resume, fork, read, list, loaded/list, turns/list, items/list, items/read, archive, unarchive, delete, unsubscribe, name/set, metadata/update, settings/update, compact/start, rollback, revert, inject_items, goal/get|set|clear, queue/add|update|delete|reorder|list|start, attachment/add|remove|list, attachmentOwner/list, readState/update, memoryMode/set, backgroundTerminals/clean, approveGuardianDeniedAction, search/stream, search/stream/cancel, searchOccurrences, realtime/appendText|appendSpeech|stop`
- turn: `turn/start, turn/steer, turn/interrupt, turn/settings/update`
- config: `config/read, config/value/write, config/batchWrite, config/mcpServer/reload, configRequirements/read, environment/info, experimentalFeature/list, permissionProfile/list, collaborationMode/list, model/list, modelProvider/list, modelProvider/config/write`
- account: `account/read, login/start, login/cancel, logout, rateLimits/read, bedrock/discover, bedrock/setup, gcp/setup, gatewayOAuth/login|read|cancel`
- MCP: `mcpServerStatus/list, mcpServer/oauth/login, mcpServer/tool/call, mcpServer/resource/read, mcpServer/event/stream/start|stop`
- skills/plugins: `skills/list, skills/config/write, plugin/list|read|search|install|uninstall|installed|reconcile|skill/read|share/list|share/save|share/updateTargets, marketplace/add|remove|upgrade, app/list|read|installed, hooks/list`
- fs/exec: `fs/readFile, writeFile, readDirectory, getMetadata, createDirectory, copy, remove, watch, unwatch, command/exec, fuzzyFileSearch/sessionStart|sessionUpdate|sessionStop`
- other: `memory/status, memory/reset, feedback/upload, externalAgentConfig/import/readHistories, remoteControl/status/read|pairing/start|client/list|client/revoke, windowsSandbox/readiness, windowsSandbox/setupStart`

Server → client notifications/requests seen in main (from `appserver_methods.txt`): `thread/started, status/changed, name/updated, archived, unarchived, deleted, closed, compacted, tokenUsage/updated, goal/updated, queue/changed, settings/updated, environment/connected|disconnected`, `turn/started, completed, plan/updated, diff/updated`, `item/started, completed, agentMessage/delta, reasoning/summaryTextDelta, reasoning/summaryPartAdded, reasoning/textDelta, commandExecution/outputDelta, commandExecution/terminalInteraction, fileChange/outputDelta, fileChange/patchUpdated, mcpToolCall/progress, plan/delta, autoApprovalReview/started|completed`; approval requests `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`, `item/tool/requestUserInput`, `item/tool/requestOptionPicker`, `item/tool/call` (dynamic app tools), `mcpServer/elicitation/request`; `account/updated, login/completed, rateLimits/updated`, `mcpServer/startupStatus/updated, oauthLogin/completed`, `skills/changed`, `fs/changed`, `windowsSandbox/setupCompleted`, `model/rerouted`, `externalAgentConfig/import/progress|completed`. Payload shapes are in the CLI docs and the generated `app-server-types` package (not extracted) [unknown for desktop-only fields].

## 5. Session and state store

- **Threads/rollouts** are owned by the CLI app-server under `$CODEX_HOME` (`sessions/`, `state_5.sqlite`; see `cli-agent-loop-tools-sandbox.md` §6) [O names in desktop code: `state_5.sqlite`].
- **Desktop SQLite** (better-sqlite3, written by `sqlite-writer.js`; `.codex-global-state.sqlite`) tables [O]: `local_thread_catalog`, `local_thread_catalog_hosts`, `local_thread_catalog_metadata`, `local_thread_catalog_sync_state`, `local_thread_catalog_history_coverage`, `local_thread_catalog_scan_checkpoints`, `local_thread_catalog_scan_entries`, `thread_timeline_ledger`, `thread_turn_summaries`, `active_chat_turns`, `inbox_items`, `automations`, `automation_runs`, `live_visualization_suggestions`, `local_app_server_feature_enablement`, `settings`. Column definitions were not extracted [unknown].
- **Global state** JSON `.codex-global-state.json` → migrated to sqlite; debounced persistence 500 ms; account-scoped "owner atoms" with prefix `electron-owner-atoms:` [O].
- Other files named in main: `codex-thread-summaries.db`, `statsig-state.json`, `production-appcast-bootstrap.json`, `scheduled-tasks.json`, `automation.toml`, `browser-tabs.json`, `browser-sidebar-page-states.json`, `transcription-history.jsonl`, `agents.json`, `skills.json`, `plugins.json`, `mcp-servers.json`, `runtime.json`, `.codex-desktop-live.json`, `app-server-diagnostics.json`, `ComputerUseAppApprovals.json`, `MessagesReadDecisions.json`, `MessagesSendApprovals.json` [O names; directories unknown because user data folders were access-denied].
- Desktop settings: §6 of `desktop-screens-and-settings.md`.

## 6. Sandbox and approvals (Windows)

- Approval policy values `untrusted | on-failure | on-request | never`; sandbox `read-only | workspace-write | danger-full-access`; network toggle applies to workspace-write; permission profiles listed via `permissionProfile/list` (`:read-only` profile used by ephemeral threads) [O].
- Approval UI: command, file change and generic permission requests (network, view paths, edit paths) with Approve (Enter) / Decline (Escape); "Guardian"/auto-review denials can be approved after the fact via `thread/approveGuardianDeniedAction` [O].
- `codex-windows-sandbox-setup.exe` [O strings]: creates local group `CodexSandboxUsers` and offline sandbox users (`sandbox_users.json`), applies capability-SID and deny-read ACLs (`deny_read_acl_state.json`, mutex `Local\CodexSandboxReadAcl`, `Global\CodexSandboxSetup`), installs firewall rules `codex_sandbox_offline_block_outbound/inbound/loopback_udp/loopback_tcp` (except proxy ports), proxy auth pipe `\\.\pipe\codex-proxy-auth-*`. Version string `0.173.0-alpha.4.1`.
- `codex-windows-sandbox-service.exe` runs as service `CodexSandboxService.OpenAI.Codex` (LocalSystem) and contains the exec-server (`--codex-run-as-fs-helper`, `fs.sandbox_request`, sandbox integrity checks, private desktop `CodexSandboxDesktop-*`) [O].
- `codex-command-runner.exe` receives a `spawn_request` over `--pipe-in/--pipe-out`, builds a restricted token with capability SIDs, spawns under ConPTY in a job on a private desktop [O].
- Readiness is checked with `windowsSandbox/readiness` (`status:"ready"`), setup via `windowsSandbox/setupStart` → `windowsSandbox/setupCompleted`; a renderer banner (`codex.windowsSandboxBanner.*`) prompts setup [O].
- Firewall inbound ports opened in the manifest: 1455 and 1457 (OAuth callback, both ChatGPT.exe and codex.exe), 3128–3159 and 8081–8112 (codex.exe proxy ranges) [O].

## 7. Skills

- Bundled skills root `res/skills/skills/.curated/` with `hatch-pet` (SKILL.md, `agents/openai.yaml`, references, Python scripts, tests) and `onboard-new-user` [O].
- Skill layout: `SKILL.md` + optional `agents/openai.yaml`, `references/`, `scripts/`, `assets/` [O].
- UI: Skills page (`/skills`, settings `skills-settings`), enable/disable via `skills/config/write`, reload command `forceReloadSkills`, change notifications `skills/changed`. `.skill` files open in the app (file association) [O].

## 8. Plugins and marketplaces

- Bundled marketplace `res/plugins/openai-bundled/.agents/plugins/marketplace.json` [O]: `{name, interface.displayName, plugins:[{name, source:{source:"local", path}, policy:{installation:"AVAILABLE", authentication:"ON_INSTALL"}, category}]}`. Plugins: `codex-app-tools`, `browser`, `unified-computer-use`, `chrome`, `computer-use`, `latex`, `plan`, `deep-research`, `visualize`.
- Plugin manifest `<plugin>/.codex-plugin/plugin.json` [O]: `name, version, description, author, license, skills:"./skills/", mcpServers:"./.mcp.json", interface{displayName, composerIcon, shortDescription, longDescription, developerName, category, capabilities[], defaultPrompt[]}`.
- `.mcp.json` example (`codex-app-tools`) [O]: server `codex_app`, `command:"cmd.exe"` launching `server.mjs` via `launch_codex_app_tools_mcp.cmd`, `enabled:false`, `default_tools_approval_mode:"approve"`, per-tool `approval_mode:"prompt"` for `automation_update, create_thread, delete_thread, send_message_to_thread, fork_thread, handoff_thread, move_thread_to_project`, `env_vars` allowlist (`CODEX_APP_TOOLS_PIPE_PATH`, `CODEX_MCP_NODE_PATH`, …), `startup_timeout_sec:10`, `tool_timeout_sec:3600`, `omit_tools_from:["deferred"]`.
- The app-tools MCP server forwards to the desktop over a named pipe (`CODEX_APP_TOOLS_PIPE_PATH`) and returns `{contentItems:[inputText|inputImage|inputAudio], success}`; turn metadata header `x-codex-turn-metadata` `{thread_id, turn_id}` [O, `server.mjs`].
- Primary runtime package (`OpenAI.CodexPrimaryRuntime…/runtime.json`) [O]: bundle 26.1204.10027, node 24.22.3-cua.1, pnpm 11.25.0, python 3.12.16, native deps libheif, jxrlib, poppler, tectonic, powershell, git; plugins `documents, pdf, presentations, spreadsheets, template-creator`. Surfaced in Settings → Configuration → Workspace tools.
- Plugin signatures directory `res/plugin-signatures/` exists; verification logic not traced [unknown].

## 9. MCP

- Servers come from `config.toml` `[mcp_servers.*]` and from plugins; desktop lists them with `mcpServerStatus/list`, reloads with `config/mcpServer/reload`, OAuth via `mcpServer/oauth/login` (client registration auto / CIMD / DCR), startup auth prompt setting `mcp_startup_authentication` [O].
- MCP Apps: tool results with UI resources render in a sandboxed frame (`codex-sandbox://…web-sandbox.oaiusercontent.com`, `sandbox-preload.js`, `mcp-annotation-runtime.js`); host↔guest messages over `codex_desktop:mcp-app-sandbox-*`; desktop advertises extension `io.modelcontextprotocol/ui` with mime types [O].
- Elicitation: `mcpServer/elicitation/request` incl. OpenAI form elicitation [O].

## 10. Codic design choices [D]

- Keep the same split: Electron main owns processes and state; renderer talks through one `contextBridge` object; agent work runs in a separate process speaking JSON-RPC over stdio. Codic can run its own backend agent in place of `codex.exe` but should keep method names (`thread/*`, `turn/*`, `item/*`) so the UI maps 1:1.
- Store desktop settings with the same three storage kinds (config file table, global-state file, renderer persisted atoms) and the same keys/defaults from the registry, renaming the TOML table to `[desktop]` in codic's own config file.
- Implement sandboxing on Windows with a simpler model first (restricted job + allowlisted roots + approval prompts); the AppContainer/firewall/service design above is the target, not a prerequisite.
- Skip ChatGPT-consumer, billing, Codex Micro, Daybreak, Rosalind, and pets unless requested.
