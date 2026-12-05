# Codex Desktop 26.1123 (Windows MSIX): finding ledger

Method: static analysis only. `app.asar` (SHA-256 `3242972EDAA620CCB7D50A7BD5CC6C62815D0334ADE4303808911E483AE8AED9`, 691 files + 8 unpacked) and `webview.asar` (SHA-256 `5609FFC31BE92C3FEA3193BEC625386595BDB74B84C48916C096D6EBE191C578`, 14,534 files) were extracted with a small header-reading script (`scratch/codex-re/ex.js`; npm registry was unreachable so `@electron/asar` could not be installed) into `D:/gptulternative/scratch/codex-re/`. REA MCP tools were not connected in this session; analysis used node scripts and string/regex extraction over minified bundles. No target was executed, so nothing here describes observed runtime behavior.

Status: **observed** = literal in shipped code/data; **inferred** = deduced from observed code; **unknown** = not established. Confidence: H/M/L.

| # | Finding | Evidence (path) | Status | Conf |
|---|---|---|---|---|
| 1 | MSIX identity OpenAI.Codex 26.1123.13983.0, DisplayName "ChatGPT", entry `app/ChatGPT.exe`, alias `chatgpt-desktop.exe` | `AppxManifest.xml` | observed | H |
| 2 | Product `openai-codex-electron` 26.1123.101703, build 33106, flavor prod, main `.vite/build/early-bootstrap.js` | `app/package.json` | observed | H |
| 3 | Runtime is Owl (Chromium 158.0.8127.89) with Electron-compatible JS API; user data dir name `Codex` | `owl-app.ini`, `owl-electron-app.json`, `158.0.8127.89.manifest` | observed | H |
| 4 | Single renderer app serves Chat, Work and Codex modes (switchToMode1..3) | `webview/.../992878.a005cf454b.js` | observed | H |
| 5 | Preload exposes `electronBridge` + `codexWindowType`; 31 `codex_desktop:*` IPC channels | `app/.vite/build/preload.js`, `ipc_main.txt` | observed | H |
| 6 | Main→view traffic re-dispatched as window `message` events; app-server traffic on a MessagePort with chunked transfer protocol `codex-host-chunked-message-v1` | `preload.js` | observed | H |
| 7 | 487 view↔main message `type` literals; git worker defines 129 request types | `early-bootstrap-916-*.js`, `worker.js` | observed (names) / inferred (semantics) | M |
| 8 | Desktop spawns `codex.exe app-server --analytics-default-enabled` with `-c features.code_mode_host=true`, stdio JSON lines, `LOG_FORMAT=json`, originator "Codex Desktop" | `app-server-host.js` @~416k–425k | observed | H |
| 9 | `initialize` capabilities: experimentalApi, explicitGatewayOauth, MCP UI extension, form elicitation, requestAttestation, optOutNotificationMethods | `app-server-host.js` @~1472k | observed | H |
| 10 | 119 app-server request methods called by the renderer; ~270 method/notification names in main | `web_methods.txt`, `appserver_methods.txt` | observed | H |
| 11 | Settings nav: 7 groups, ~50 slugs, redirect rules for local-environments/cloud-settings/mcp-settings | `webview/.../468418.c5aae49ae7.js`, `107421.99c8f0e46c.js` | observed | H |
| 12 | Desktop settings registry: 110 records parsed + 10 variable-key records; storage kinds configuration / global-state / persisted-atom | `early-bootstrap.js` @~205k, `sqlite-writer.js` @~329k (`lE/lk/lx`) | observed | H |
| 13 | "configuration" settings persist in `$CODEX_HOME/config.toml` table `[desktop]` | `early-bootstrap-404-*.js` @~943k (`parse(...).desktop`), @~954k (`join(codexHome,"config.toml")`) | observed | H |
| 14 | Global state file names `.codex-global-state.json` / `.sqlite`; directory = Electron userData (`%APPDATA%/Codex`) | `early-bootstrap-404-*.js` module 95642 | names observed, directory inferred | M |
| 15 | Desktop SQLite tables (thread catalog, timeline ledger, automations, inbox, settings, turn summaries) | `sqlite-writer.js`, `app-server-host.js` (`CREATE TABLE`) | observed | H |
| 16 | 152 commands with default keybindings, shared with VS Code extension and browser builds | `992878.a005cf454b.js`, scratch `commands.tsv` | observed | H |
| 17 | 60,611 UI strings with ids (settings 5,425; composer 1,241; sidebarElectron 274) | scratch `messages.tsv`; locale key list `locales/keys.*.json.codex-gzip` (43,229 keys) | observed | H |
| 18 | Routes incl. `/local/:conversationId`, `/remote/:taskId`, `/settings/*`, `/skills`, `/plugins`, `/automations`, `/scheduled/:automationId`, `/inbox`, `/pull-requests` | scratch `web_routes.txt`, `web_routes2.txt` | observed | H |
| 19 | Deep links `codex://launch`, `codex://settings/connections`, etc.; protocol registered in manifest | `early-bootstrap*.js`, `AppxManifest.xml` | observed | H |
| 20 | Windows sandbox: setup exe creates `CodexSandboxUsers`, ACLs, offline firewall rules; LocalSystem service `CodexSandboxService.OpenAI.Codex`; command runner spawns with capability SIDs on private desktop via ConPTY | strings of `codex-windows-sandbox-setup.exe`, `-service.exe`, `codex-command-runner.exe`; manifest | observed (strings) / inferred (flow) | M |
| 21 | Inbound firewall ports 1455, 1457, 3128–3159, 8081–8112 | `AppxManifest.xml` | observed | H |
| 22 | Bundled marketplace `openai-bundled` with 9 plugins; plugin.json and .mcp.json formats | `res/plugins/openai-bundled/...` | observed | H |
| 23 | `codex_app` MCP server tools requiring prompt: automation_update, create_thread, delete_thread, send_message_to_thread, fork_thread, handoff_thread, move_thread_to_project | `codex-app-tools/.mcp.json`, `server.mjs` | observed | H |
| 24 | Bundled skills `hatch-pet`, `onboard-new-user` | `res/skills/skills/.curated/` | observed | H |
| 25 | Primary runtime bundle 26.1204.10027: node 24.22.3-cua.1, python 3.12.16, pnpm 11.25.0; plugins documents/pdf/presentations/spreadsheets/template-creator | runtime package `runtime.json` | observed | H |
| 26 | Approval/sandbox/web-search/verbosity/reasoning-summary option sets in Settings → Configuration | `messages.tsv` `settings.agent.configuration.*` | observed | H |
| 27 | Hooks events list (13 + Interrupt) and handler kinds (command, MCP tool, prompt, agent) | `messages.tsv` `settings.hooks.*` | observed | H |
| 28 | Webview CSP: `default-src 'none'`, script-src self + wasm-unsafe-eval, frames for `codex-sandbox://*.web-sandbox.oaiusercontent.com` | `webview/index.html` | observed | H |
| 29 | Feature visibility depends on Statsig gates (e.g. `codex_desktop_idle_updates_default_on`, dynamic config `codex-app-auto-archive`) | `early-bootstrap-916-*.js` @~1.90M | observed | H |
| 30 | Slash command set inferred from `composer.<x>SlashCommand` ids | `messages.tsv` | inferred | M |

## Observed vs design choice

Everything in the four `desktop-*.md` files is labelled. Design choices for codic (recommendations only) are confined to `desktop-ipc-and-architecture.md` §10 and the responsive note in `desktop-screens-and-settings.md` §8.

## Search boundaries

- String/regex extraction over minified JS; objects whose fields the minifier merged were left as "unparsed" rather than guessed.
- CSS breakpoints, numeric layout values and component trees were not extracted.
- Native binaries were inspected by printable strings only; no disassembly.
- User data (`C:/Users/pc/.codex`, `%APPDATA%/codex`, `%APPDATA%/Codex`) and the ChatGPT Desktop package were access-denied from this sandbox; no secrets were read.
