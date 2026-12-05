# Codex CLI 0.170.0: commands and flags

Source: `codex.exe <sub> --help` for every subcommand (raw captures in `_raw/help-*.txt`). Status: **observed** unless marked otherwise. Behavior sentences are the help text, paraphrased. Items marked *(inferred)* come from reading strings or protocol names, not from running the command.

## 0. Launch chain (observed, `bin/codex.js`)

1. `codex`, `codex.cmd`, `codex.ps1` all start `bin/codex.js` (Node ESM, `engines.node >=16`).
2. It maps `process.platform/arch` to a target triple (`x86_64-pc-windows-msvc` etc.) and resolves the optional dependency `@openai/codex-<platform>` (`win32-x64`, `win32-arm64`, `linux-x64|arm64` (musl), `darwin-x64|arm64`).
3. Executable path: `<pkg>/vendor/<triple>/bin/codex.exe` (the `codex` binary on Unix).
4. It sets `CODEX_MANAGED_PACKAGE_ROOT=<package root>` and exactly one of `CODEX_MANAGED_BY_NPM|BUN|PNPM|VITE_PLUS=1` (package manager detection: pnpm `.modules.yaml`, vite-plus `packages/@openai/codex.json`, `npm_config_user_agent`, `npm_execpath`, `.bun/install/global`). The native binary uses these to print the right update hint.
5. On Unix with `process.execve` it replaces Node. On Windows (and old Node) it spawns the child with `stdio: inherit`, forwards SIGINT/SIGTERM/SIGHUP, and mirrors the exit code (`128 + signal` for signals).
6. Vendor layout (`codex-package.json`: `layoutVersion 1`, `entrypoint bin/codex.exe`, `resourcesDir codex-resources`, `pathDir codex-path`):
   - `bin/codex.exe` (385 MB, Rust), `bin/codex-code-mode-host.exe` (80 MB)
   - `codex-path/rg.exe` (ripgrep, put on PATH for the agent)
   - `codex-resources/codex-command-runner.exe`, `codex-resources/codex-windows-sandbox-setup.exe`
7. On start the binary prints `WARNING: proceeding, even though we could not create PATH aliases: ... (os error 183)` when alias files already exist. Harmless (observed).

## 1. Global / shared options

Present on the root command and most subcommands (observed):

| Flag | Meaning |
|---|---|
| `-c, --config <key=value>` | Override any config key. Dotted path for nesting. Value parsed as TOML; if it fails, raw string. e.g. `-c model="o3"`, `-c 'sandbox_permissions=["disk-full-read-access"]'`, `-c shell_environment_policy.inherit=all`. |
| `--enable <FEATURE>` / `--disable <FEATURE>` | Repeatable. Same as `-c features.<name>=true/false`. |
| `--strict-config` | Error out when `config.toml` has fields this version does not recognize. |
| `-h, --help` / `-V, --version` | Standard. `codex --version` prints `codex-cli 0.170.0`. |

## 2. Root (interactive TUI): `codex [OPTIONS] [PROMPT]`

With no subcommand, options are forwarded to the interactive CLI.

| Flag | Meaning |
|---|---|
| `[PROMPT]` | Optional initial user prompt. |
| `-i, --image <FILE>...` | Attach image(s) to the initial prompt. |
| `-m, --model <MODEL>` | Model override. |
| `--oss` | Use open-source (local) provider. |
| `--local-provider <lmstudio\|ollama>` | Pick local provider; without it `--oss` uses config default or shows a selector. |
| `-p, --profile <NAME>` | **v2 profiles**: layer `$CODEX_HOME/<name>.config.toml` on top of base user config (a file, not a `[profiles.x]` table; see config reference). |
| `-s, --sandbox <read-only\|workspace-write\|danger-full-access>` | Sandbox policy for model-generated shell commands. |
| `-a, --ask-for-approval <on-request\|never>` | Approval policy. Help lists only `on-request` and `never` here, although the protocol also has `untrusted` and a `granular` object (see agent-loop doc). |
| `--approve-for-me` | Route approval requests through automatic review using the workspace-write sandbox. |
| `--dangerously-bypass-approvals-and-sandbox` | No prompts, no sandbox. |
| `--dangerously-bypass-hook-trust` | Run enabled hooks without persisted hook trust for this invocation. |
| `-C, --cd <DIR>` | Working root. |
| `--worktree` | Run in a new managed Git worktree. |
| `--add-dir <DIR>` | Extra writable directories. |
| `--search` | Enable live web search (native Responses `web_search` tool, no per-call approval). |
| `--no-alt-screen` | Inline TUI mode, keeps terminal scrollback. |
| `--no-daemon` | Do not use the shared background server even if running. |
| `--remote <ADDR>` | Connect the TUI to a remote app server: `ws://host:port`, `wss://host:port`, `unix://`, `unix://PATH`. |
| `--remote-auth-token-env <ENV_VAR>` | Env var holding the bearer token for the remote websocket. |

Subcommand list (observed from root help): `agents, exec (e), review, login, logout, mcp, plugin, app-server, remote-control, app, completion, update, doctor, sandbox, debug, apply (a), resume, queue, archive, delete, migrate-rollouts, migrate-nfs-db, unarchive, fork, cloud, exec-server, features, help`.

## 3. `codex exec [OPTIONS] [PROMPT]` (alias `e`)

Non-interactive run. Subcommands: `resume`, `fork`, `review`.

- `[PROMPT]`: instructions; if omitted or `-`, read stdin. If stdin is piped and a prompt is also given, stdin is appended as a `<stdin>` block.
- Flags: `-i/--image`, `-m`, `--oss`, `--local-provider`, `-p`, `-s`, `--approve-for-me`, `--dangerously-bypass-approvals-and-sandbox`, `--dangerously-bypass-hook-trust`, `-C`, `--worktree`, `--add-dir`, `--strict-config`, `-c/--enable/--disable` (same as above).
- Exec-only flags:
  - `--thread-source <SOURCE>`: source classification for new/forked threads.
  - `--cyber-access-program <standard|daybreak_blue|daybreak_red>`: experimental, OpenAI provider only; not supported with review; fork requires a prompt.
  - `--skip-git-repo-check`: allow running outside a Git repo (default: refuses).
  - `--trust`: save project trust for future chats incl. MCP commands outside sandbox; persists even with `--ephemeral`; does not override explicit untrusted.
  - `--ephemeral`: do not persist session files.
  - `--ignore-user-config`: skip `$CODEX_HOME/config.toml` (auth still uses `CODEX_HOME`).
  - `--ignore-rules`: skip user and project execpolicy `.rules` files.
  - `--output-schema <FILE>`: JSON Schema for the final response shape.
  - `--color <always|never|auto>` (default auto).
  - `--json`: print events to stdout as JSONL (event names in the agent-loop doc).
  - `-o, --output-last-message <FILE>`: write final agent message to a file.
- Note: no `-a` flag in exec help (observed): exec runs non-interactively with approval `never` semantics *(inferred)*.
- `codex exec resume [SESSION_ID] [PROMPT]`, `codex exec fork`, `codex exec review`: same as top-level equivalents but headless. `--worktree` cannot resume an existing session; use `codex exec fork --worktree` (string observed).

## 4. `codex review [PROMPT]`

Non-interactive code review. `[PROMPT]` custom instructions (`-` = stdin). Flags: `--uncommitted` (staged, unstaged, untracked), `--base <BRANCH>`, `--commit <SHA>`, `--title <TITLE>` (commit title in summary), `--trust`, `--strict-config`, `-c/--enable/--disable`. `--worktree` is not supported for review (string observed). Protocol ReviewTarget variants: `uncommittedChanges`, `baseBranch{branch}`, `commit{sha,title?}`, `custom{instructions}`.

## 5. `codex resume [SESSION_ID] [PROMPT]` / `codex fork [SESSION_ID] [PROMPT]`

- `SESSION_ID`: UUID or session name; UUID wins if it parses (fork: UUID only per help text). Without id, a picker is shown.
- `--last`: continue / fork the most recent recorded session without picker.
- `--all`: disable cwd filtering and show a CWD column.
- `--include-non-interactive` (resume only): include non-interactive sessions in picker and `--last`.
- Plus all root TUI flags (`-i -m --oss --local-provider -p -s --approve-for-me --dangerously-* -C --worktree --add-dir -a --search --no-alt-screen --no-daemon --remote --remote-auth-token-env`).
- `codex fork --worktree` requires an explicit session id (string observed).

## 6. Session lifecycle commands

| Command | Behavior |
|---|---|
| `codex queue --thread <THREAD> --message <TEXT> [--resume] [--remote ..] [--remote-auth-token-env ..] [-p] [-C]` | Queue a message for an existing session (UUID or exact name). `--resume` then tries to resume the thread on the local daemon or `--remote` server; failure to resume is a warning, exit still 0. |
| `codex archive <SESSION>` | Archive by id or name. |
| `codex unarchive <SESSION>` | Reverse. |
| `codex delete <SESSION> [--force]` | Permanently delete. `--force` skips the prompt and requires a UUID. |
| `codex migrate-rollouts [--apply] [--thread <ID>...] [--max-mib-per-second <MIB>] [--json] [--verbose]` | Inspect or migrate legacy local sessions to paginated thread history. Without `--apply` only reports eligible sessions. |
| `codex migrate-nfs-db [--staging-dir <DIR>]` | Experimental. Migrate configured SQLite DBs to DELETE journal mode in place for NFS. Stop all SQLite clients first; WAL backups retained. |
| `codex agents [--no-daemon] [--remote ..] [-C <DIR>] [--no-alt-screen]` | Agent command center TUI to browse and switch sessions. `--no-daemon` runs with an embedded app server. `-C` = directory for new tasks on a remote server. |

(archive/delete/unarchive also accept the TUI-shared flags in help output: `--remote`, `-i`, `-s`, `-C`, `--worktree`, `--add-dir`; they are inherited arg groups and mostly meaningless there *(inferred)*.)

## 7. Auth

- `codex login [--with-api-key] [--with-access-token] [--device-auth]`; `codex login status`. `--with-api-key` reads key from stdin (`printenv OPENAI_API_KEY | codex login --with-api-key`); `--with-access-token` reads `CODEX_ACCESS_TOKEN` style token from stdin; `--device-auth` device-code flow. Bare `codex login` = browser ChatGPT flow *(inferred)*.
- `codex logout`: remove stored credentials.
- Env vars related: `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN`, `CODEX_AUTH*`, `CODEX_APP_SERVER_LOGIN_ISSUER` (strings).

## 8. MCP management: `codex mcp`

- `list [--json]`, `get <NAME> [--json]`, `remove <NAME>`, `logout <NAME>`.
- `add <NAME> (--url <URL> | -- <COMMAND>...)` with `--env KEY=VALUE` (stdio only), `--bearer-token-env-var <ENV_VAR>` (HTTP only), `--oauth-client-id`, `--oauth-client-secret`, `--oauth-client-registration <auto|cimd|dcr>` (immediate login only), `--oauth-resource <RESOURCE>`.
- `login <NAME> [--no-browser] [--scopes a,b] [--oauth-client-registration auto|cimd|dcr]`: OAuth login for a streamable-HTTP server.
- Config is written to `[mcp_servers.<name>]` in config.toml *(inferred from `codex mcp add` semantics and key names)*.

## 9. Plugins: `codex plugin`

- `add <PLUGIN[@MARKETPLACE]> [-m <MARKETPLACE>] [--json]`, `remove`, `list [-m ..] [--json] [--available]` (`--available` includes uninstalled marketplace plugins in JSON).
- `marketplace add|list|upgrade|remove`: local or Git marketplace sources; `upgrade` refreshes Git marketplace snapshots.
- Plugin manifest path string: `.codex-plugin/plugin.json`.

## 10. App server and remote

- `codex app-server [--listen stdio://|unix://[PATH]|ws://IP:PORT|off] [--stdio] [--ws-auth capability-token|signed-bearer-token] [--ws-token-file ..] [--ws-token-sha256 ..] [--ws-shared-secret-file ..] [--ws-issuer ..] [--ws-audience ..] [--ws-max-clock-skew-seconds ..] [--startup-sign-out] [--print-startup-config] [--startup-client-info <JSON>] [--cloud-skills-snapshot <PATH>] [--code-mode-host <URL>] [--analytics-default-enabled] [--strict-config]`. Default transport stdio. Analytics are off by default for app-server unless `[analytics] enabled` opts in or `--analytics-default-enabled` (used by IDE extension).
- `app-server daemon bootstrap|start|restart|update|enable-remote-control|disable-remote-control|stop|version`; `app-server proxy --sock <PATH>` (stdio to Unix socket); `app-server generate-ts --out <DIR> [--prettier <BIN>] [--experimental]`; `app-server generate-json-schema --out <DIR> [--experimental]`.
- `codex remote-control [start|stop|pair] [--json] [--no-daemon]`: manage the daemon with remote control enabled; `pair` prints a short-lived manual pairing code.
- `codex exec-server [--listen ws://IP:PORT|stdio] [--ws-auth ..] [--remote <URL>] [--remote-transport noise|direct] [--environment-id ..] [--name ..] [--use-agent-identity-auth] [--registration-bearer-stdin] [--executor-credential-stdin] [--chatgpt-token-stdin] [--chatgpt-account-id ..] [--aws-sigv4 --aws-profile --aws-region --aws-service(default execute-api)] [--exit-on-stdin-close] [--concurrent-requests N (default 1)] [--linux-sandbox-pid-namespace isolate|inherit] [--proxy-private-ips-via-upstream]`; `exec-server forward --connect <WS URL> --remote <URL> --environment-id <ID>`. Env: `CODEX_EXEC_SERVER_PROXY_PRIVATE_IPS_VIA_UPSTREAM`, `CODEX_EXEC_SERVER_EXIT_ON_STDIN_CLOSE`.

## 11. Utility commands

| Command | Behavior |
|---|---|
| `codex sandbox [OPTIONS] [COMMAND]...` | Run a command under the Codex sandbox (Windows: restricted token). Options: `--sandbox-state-json <JSON>` (opaque value from `codex/sandbox-state`), `--sandbox-state-readable-root <ROOT>` (repeat), `--sandbox-state-disable-network`, `-P/--permission-profile <NAME>`, `-p/--profile`, `-C`, `--include-managed-config`. `codex sandbox uninstall` removes legacy Windows sandbox accounts/network rules (run as admin; keeps Codex home). |
| `codex debug models [--bundled]` | Render the raw model catalog JSON; `--bundled` skips refresh. |
| `codex debug prompt-input [PROMPT] [-i FILE...]` | Render model-visible prompt input list as JSON (no model call). |
| `codex debug app-server send-message-v2` | App-server debugging. |
| `codex features list|enable <F>|disable <F>` | Inspect flags (stage + effective state) or persist to config.toml. |
| `codex doctor [--json] [--network-only] [--summary] [--all] [--no-color] [--ascii]` | Diagnose install, config, auth, runtime. `--json` is a redacted report; `--network-only` runs config, network environment, provider HTTP and Responses WebSocket checks. |
| `codex completion [bash|elvish|fish|powershell|zsh]` | Shell completions, default bash. |
| `codex update` | Update to latest. |
| `codex app [PATH] [--download-url <URL>]` | Launch Desktop app, open installer if missing. |
| `codex apply <TASK_ID>` (`a`) | `git apply` the latest diff produced by a cloud agent task. |
| `codex cloud [exec|status|list|apply|diff]` | Codex Cloud tasks. `exec --env <ENV_ID> [--attempts N (default 1)] [--branch ..] [QUERY]`; `list [--env ..] [--limit 1-20 (default 20)] [--cursor ..] [--json]`. Bare `codex cloud` opens a TUI task browser. |

## 12. Feature flags (observed, `codex features list`, 0.170.0)

Columns: name, stage, effective default. Stages: stable, experimental, under development, deprecated, removed. Full list in `_raw/features-list.txt` (about 190 entries). Effective-true stable ones that matter for parity: `shell_tool`, `unified_exec`, `unified_exec_tty`, `shell_snapshot`, `view_image`, `apps`, `plugins`, `hooks`, `goals`, `guardian_approval`, `fast_mode`, `skill_search`, `skill_mcp_dependency_install`, `tool_suggest`, `tool_call_mcp_elicitation`, `write_stdin_approval`, `incremental_tools`, `browser_use`, `computer_use`, `in_app_browser`, `image_generation`, `secret_auth_storage`, `code_mode_host`, `daemon_auto_start`, `mentions_v2`, `enable_request_compression`, `unbounded_connection_retries`, `reasoning_effort_override`. Stable but off by default: `memories`, `multi_agent_v2`, `recommended_plugins`, `gateway_setup_wizard`, `gcp_setup_wizard`. Experimental off: `network_proxy`, `respect_system_proxy`, `prevent_idle_sleep`, `analytics_plan_history`, `login_shell_package_path`. Removed but listed: `apply_patch_freeform`, `undo`, `steer`, `personality`, `worktrees` (true), `tool_search`, `js_repl`.
