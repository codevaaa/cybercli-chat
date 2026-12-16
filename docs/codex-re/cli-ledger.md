# Codex CLI 0.170.0: finding ledger

Target: `@openai/codex` 0.170.0 at `C:/Users/pc/AppData/Roaming/npm/node_modules/@openai/codex` (Windows x64 platform package `@openai/codex-win32-x64`, native `codex.exe` 385,571,120 bytes).
Method: static analysis only plus harmless commands (`--version`, `--help` for all 60+ subcommands, `features list`, `debug models --bundled`, `debug prompt-input`, `completion powershell`, `app-server generate-json-schema|generate-ts`). No model call, no login, no network, no exec of agent turns.
Tooling note: the REA MCP tools were not available in this session, so the REA workflow was applied by hand (inventory, summary-first, string/section extraction with Node, evidence files kept on disk). No REA Evidence IDs exist. Evidence references below are file paths.
Isolation: all runs that could write state used `CODEX_HOME=D:/gptulternative/gptulternative/scratch/codex-home-re` (created by Codex itself, holds `skills/.system`), cwd `scratch/`. Generated protocol files are in `scratch/codex-schema/`. Nothing was committed.

Status values: **observed** (directly shown by a run or shipped file), **inferred** (reasoned from observed pieces), **unknown**.
Confidence: H / M / L.

| # | Finding | Evidence | Status | Conf |
|---|---|---|---|---|
| 1 | npm package is a thin Node launcher (`bin/codex.js`) that execs the platform binary from `@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe`; sets `CODEX_MANAGED_BY_*` and `CODEX_MANAGED_PACKAGE_ROOT` | `bin/codex.js`, `codex-package.json` | observed | H |
| 2 | Vendor payload: `codex.exe`, `codex-code-mode-host.exe`, `codex-path/rg.exe`, `codex-resources/codex-command-runner.exe`, `codex-resources/codex-windows-sandbox-setup.exe` | directory listing | observed | H |
| 3 | `codex --version` = `codex-cli 0.170.0`; startup prints a harmless PATH-alias warning (os error 183) | run | observed | H |
| 4 | Subcommand set: agents, exec(e), review, login, logout, mcp, plugin, app-server, remote-control, app, completion, update, doctor, sandbox, debug, apply(a), resume, queue, archive, delete, migrate-rollouts, migrate-nfs-db, unarchive, fork, cloud, exec-server, features | `_raw/help-*.txt` | observed | H |
| 5 | No `mcp-server` subcommand in 0.170.0 | root help | observed | H |
| 6 | Profiles are v2 files `$CODEX_HOME/<name>.config.toml`; legacy `[profiles.x]`/`profile=` is rejected with `--profile` | help + error string | observed | H |
| 7 | `-a` exposes only `on-request` and `never`; protocol also has `untrusted` and `granular{...}` | help vs `AskForApproval` schema | observed | H |
| 8 | Sandbox modes `read-only`, `workspace-write`, `danger-full-access`; `SandboxPolicy` variants incl. `externalSandbox` | help + schema | observed | H |
| 9 | Windows sandbox: restricted token (help), setup + runner helper exes, modes `elevated/unelevated/mxc`, legacy cleanup via `codex sandbox uninstall` | help, strings, vendor files | observed (mechanism internals inferred) | M |
| 10 | TUI is an app-server client; shared daemon by default, `--no-daemon` for embedded; remote via `--remote ws/wss/unix` | help, feature table (`tui_app_server` removed/true, `daemon_auto_start`) | observed | H |
| 11 | App-server protocol: ~190 client request methods, ~95 server notifications, 11 server requests, full JSON Schema + TS generated locally | `scratch/codex-schema/json/*.json`, `ts/*.ts` | observed | H |
| 12 | Model-visible prompt = tools list, developer base instructions, skills+permissions+collab-mode, multi-agent role/mode, user AGENTS.md + environment_context, user text | `_raw/prompt-input.txt` | observed | H |
| 13 | Bundled catalog sets `tool_mode: code_mode_only`, so the model sees one JS `exec` tool with nested `exec_command`, `write_stdin`, `apply_patch`, `view_image`, MCP resource tools | `_raw/prompt-input.txt`, `_raw/models-bundled.json` | observed | H |
| 14 | `exec_command` and `write_stdin` schemas (cmd, workdir, shell, tty, login, yield_time_ms, max_output_tokens, sandbox_permissions, justification, prefix_rule; session_id, chars) | `_raw/prompt-input.txt` | observed | H |
| 15 | `apply_patch` is a freeform (non-JSON) tool; envelope starts with `*** Begin Patch`; headers Add/Delete/Update File | prompt + binary error strings | observed (grammar of hunks inferred) | M |
| 16 | Approval decisions and request shapes for commands, file changes, permissions, MCP elicitation | schema files | observed | H |
| 17 | Exec policy `.rules` use `prefix_rule(pattern=..., decision="allow")`; approving can amend rules | strings + `ExecPolicyAmendment.ts` + prompt text | observed (full rule language inferred) | M |
| 18 | Hook events (14), handler types (4), trust states | schema `HookEventName`, `HookHandlerType` | observed | H |
| 19 | Rollout line tags `session_meta`, `response_item`, `event_msg`, `turn_context`, `compacted`; files `rollout-*.jsonl` (+ compressed), `sessions/`, `archived_sessions/` | strings | observed (tags) / inferred (envelope fields, dir sharding) | M |
| 20 | Thread/turn/item model, `Thread` object, resume/fork params, history modes legacy/paginated | schema | observed | H |
| 21 | `codex exec --json` event names (`thread.started`, `turn.started|completed|failed`, `item.started|updated|completed`, `error`) and item types (agent_message, reasoning, command_execution, file_change, mcp_tool_call, collab_tool_call, web_search, todo_list) | strings in `exec\src\lib.rs` region | observed (names) / inferred (field shapes) | M |
| 22 | Config key table (`ConfigToml`, `TuiToml`, `RawMcpServerConfig`, `MemoriesToml`, model provider fields), packaged defaults TOML, env var list | strings + schema | observed (names) / unknown (types, many defaults) | M |
| 23 | Slash command descriptions (about 55) and names (about 28 directly) | strings | observed (text) / inferred (name to description pairing) | M |
| 24 | Keymap action ids (89+ across 14 contexts) | strings | observed (ids) / unknown (default chords) | M |
| 25 | Feature flag table (~190 flags with stage and effective state) | `features list` | observed | H |
| 26 | Model catalog (14 models, contexts 272k to 500k, effort levels low..ultra, `gpt-6.2-sol` first) | `debug models --bundled` | observed | H |
| 27 | Skill system: `SKILL.md`, roots table, system skills in `$CODEX_HOME/skills/.system` (imagegen, openai-docs, skill-creator, skill-installer), scopes user/repo/system/admin | prompt, schema | observed | H |
| 28 | Plugin system: marketplaces (local/git), plugin sources (local/git/npm/remote), manifest `.codex-plugin/plugin.json` | schema, strings | observed | M |
| 29 | `C:/Users/pc/.codex` exists but listing it was denied by the OS sandbox of this agent session | `Get-ChildItem` Access denied | observed | H |
| 30 | `CODEX_HOME` is honored (skills root moved to the scratch dir) | `_raw/prompt-input.txt` skill roots table | observed | H |
| 31 | The Codex system prompt text itself is in `base_instructions` of every catalog entry (25,933 chars for the first) | `models-bundled.json` | observed | H |
| 32 | Built-in subagent system (`spawn_agent`, `followup_task`, `send_message`, `interrupt_agent`, `list_agents`, `wait_agent`; 4 slots; `/root/...` task paths) | prompt tools and role text | observed | H |

## Observed vs design choice

Everything under "observed" or "inferred" above describes Codex. Anything under heading 15 of `cli-agent-loop-tools-sandbox.md` and any `[D]` mark is a suggestion for cybercoder, not a Codex fact.

## Search boundaries (bounded negatives)

- Searched `codex --help` and all 60 subcommand helps: no `mcp-server`, no `execpolicy`, no `proto` subcommand. Not claimed absent from the binary, only from the CLI surface.
- Strings pass covered runs of at least 6 printable bytes in the whole `codex.exe` (30 MB of text). Rust rodata concatenates names without separators, so order and grouping of names was recovered only where a serde struct table was contiguous.
- Not examined: disassembly of `codex.exe` logic, `codex-code-mode-host.exe`, sandbox helper exes (they were not run), Desktop app (`OpenAI.Codex_*` in WindowsApps) which was outside this task's CLI scope.
