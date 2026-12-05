# Codex CLI 0.170.0: agent loop, tools, sandbox, sessions, MCP, skills, TUI, exec stream

Legend. **[O]** observed (ran a command, read a shipped file, or read a generated schema). **[S]** string evidence inside `codex.exe` (static, not executed). **[I]** inferred. **[D]** design suggestion for cybercoder, not a Codex fact.
Evidence files: `_raw/prompt-input.txt` (output of `codex debug prompt-input`), `_raw/models-bundled.json` (`codex debug models --bundled`), `_raw/features-list.txt`, `_raw/help-*.txt`, generated protocol schemas in `D:/gptulternative/gptulternative/scratch/codex-schema/{json,ts}` (`codex app-server generate-json-schema|generate-ts --experimental`), strings dump `scratch/codex-schema/strings.txt`.

## 1. Process architecture

- **[O]** One Rust binary `codex.exe` hosts everything: TUI, `exec`, `review`, `mcp`, `app-server`, `exec-server`, `cloud`, `sandbox`, `debug`.
- **[O]** The TUI is a client of the **app server** (feature `tui_app_server` is "removed, true", so always on). `codex` talks to a shared background server unless `--no-daemon` (embedded server); `--remote ws://|wss://|unix://` targets a remote one. `daemon_auto_start` is stable and true.
- **[O]** App-server protocol: JSON-RPC 2.0 lite (messages `JSONRPCRequest|Response|Error|Notification`), transports `stdio://` (default), `unix://[PATH]`, `ws://IP:PORT`, `off`. Websocket auth: capability token (file + sha256) or signed JWT bearer (shared secret file, issuer, audience, clock skew).
- **[O]** Handshake: client sends `initialize{clientInfo, capabilities{experimentalApi, requestAttestation, requiredHumanApproval?, explicitGatewayOauth?, mcpServerOpenaiFormElicitation?, optOutNotificationMethods?[], extensions?{}}}`, then notification `initialized`.
- **[O]** Companion processes: `codex-code-mode-host.exe` (V8 isolate that runs the model's JS, see 3.1), `codex-command-runner.exe` and `codex-windows-sandbox-setup.exe` (Windows sandbox), `rg.exe` on PATH for the agent.
- **[O]** Core loop is a submission queue: log targets `core\src\session\handlers.rs` with `Submission{id, op}`; `Agent loop exited`, `Shutting down Codex instance` **[S]**. Turn-level interface to clients is `turn/start`, `turn/steer`, `turn/interrupt` (below).

## 2. The turn loop

**[O]** from protocol, **[I]** where noted.

1. `thread/start{model?, modelProvider?, cwd?, approvalPolicy?, approvalsReviewer?, sandbox?, permissions?, baseInstructions?, developerInstructions?, config?{}, personality?, serviceTier?, ephemeral?, dynamicTools?[], environments?[], historyMode?(legacy|paginated), threadSource?, multiAgentMode?, runtimeWorkspaceRoots?, projectId?, ...}` returns `ThreadStartResponse{thread, model, modelProvider, cwd, approvalPolicy, approvalsReviewer, sandbox, activePermissionProfile, instructionSources[], reasoningEffort, serviceTier, multiAgentMode, disabledPluginIds, runtimeWorkspaceRoots}`.
2. `turn/start{threadId, input: UserInput[], + per-turn overrides: cwd, approvalPolicy, approvalsReviewer, sandboxPolicy, permissions, model, effort, summary, personality, serviceTier, outputSchema, collaborationMode{mode: plan|default, settings{model, reasoning_effort, developer_instructions}}, environments, additionalContext, clientUserMessageId, multiAgentMode, ...}`.
   `UserInput` = `text{text, text_elements[]}` | `image{url|fileId}` | `localImage{path, detail?}` | `audio` | `localAudio{path}` | `skill{name,path}` | `mention{name,path}`.
3. Server streams notifications: `turn/started`, many `item/started` / `item/*/delta` / `item/completed`, `turn/diff/updated`, `turn/plan/updated`, `thread/tokenUsage/updated`, then `turn/completed{threadId, turn{id, status completed|interrupted|failed|inProgress, items[], error?, startedAt, completedAt, durationMs}}`.
4. Mid-turn the server issues **server requests** that the client must answer (approvals, user input, elicitation, dynamic tool calls, time read, token refresh). See section 5.
5. `turn/steer{threadId, expectedTurnId, input[]}` injects user input into the running turn (errors seen in strings: `no_active_turn`, `expected_turn_mismatch`, `non_steerable_review`, `non_steerable_compact`, `empty_input`, `input_too_large`). `turn/interrupt` cancels. `thread/queue/{add,list,update,delete,reorder,start}` holds queued messages while a turn runs (TUI key `composer.queue`). **[O]**
6. Model sampling is the OpenAI **Responses API** shape **[O]**: items `message`, `reasoning`, `function_call`, `function_call_output`, `custom_tool_call`, `custom_tool_call_output`, `local_shell_call`, `web_search_call`, `image_generation_call`, `tool_search_call/output`, `compaction`, `context_compaction`, `additional_tools`, `agent_message` (`ResponseItem.ts`). Message phase: `commentary | partial_answer | final_answer`. Reasoning items can carry `encrypted_content`.
7. Loop **[I]**: build prompt (section 3.2), stream response, for each tool call run it (policy gate, sandbox, execute), append output as `*_output` item, sample again until a final answer with no pending calls. Auto compaction when `model_auto_compact_token_limit` exceeded (`thread/compact/start`, notifications `thread/compacted`, item `contextCompaction`; compaction kinds in strings: `pre_turn`, `mid_turn`, `post_turn`, `standalone_turn`, `context_limit`, `model_downshift`, `prefix_compaction`). Retries: `request_max_retries`, `stream_max_retries`, `stream_idle_timeout_ms`, feature `unbounded_connection_retries`.
8. `effective_context_window_percent: 95`, `context_window` and `max_context_window` come from the model catalog. Tool output truncation policy `{mode: tokens, limit: 10000}` for every bundled model **[O]**.

### 2.1 Thread items (UI/event model) **[O]**

`ThreadItem` variants: `userMessage{content[], clientId?}`, `hookPrompt`, `agentMessage{text, phase?, memoryCitation?, delivery?, moderation?, questions?}`, `functionCallOutput`, `plan{text}`, `reasoning{summary[], content[]}`, `commandExecution{command, cwd, commandActions[], status inProgress|completed|failed|declined, aggregatedOutput?, exitCode?, durationMs?, processId?, source?, scriptPath?, pluginId?}`, `fileChange{changes[{path, kind{add|delete|update{move_path}}, diff}], status}`, `mcpToolCall{server, tool, arguments, result?, error?, status, durationMs?, mcpAppResourceUri?, readOnlyHint?, pluginId?}`, `dynamicToolCall{namespace?, tool, arguments, contentItems?, success?, status}`, `collabAgentToolCall{tool, senderThreadId, receiverThreadIds[], prompt?, model?, reasoningEffort?, agentsStates{}, status}`, `subAgentActivity`, `webSearch{query, action?}`, `imageView{path}`, `sleep{durationMs}`, `imageGeneration`, `enteredReviewMode{review}`, `exitedReviewMode{review}`, `contextCompaction`.
`CommandAction` (parsed command for UI): `read{name,path}`, `listFiles{path?}`, `search{query?,path?}`, `unknown`.

## 3. Prompt assembly and tools

### 3.1 Observed model-visible prompt (`codex debug prompt-input hello`, run with an isolated `CODEX_HOME`, cwd `scratch`) **[O]**

Returned list (7 items):

0. `additional_tools` (role developer): tool namespaces
   - `functions`: `exec` (custom/freeform, grammar below), `wait`, `request_user_input` (Plan mode only), `request_user_input_async`, `send_message_to_user_async`
   - `clock`: `sleep{duration_ms 1..43200000}` (ends early on new input)
   - `collaboration`: `spawn_agent{task_name, message, model?, reasoning_effort?, fork_turns? (all|none)}`, `followup_task{target, message}`, `send_message{target, message}`, `interrupt_agent{target}`, `list_agents{path_prefix?}`, `wait_agent{timeout_ms? default 30000, min 10000, max 3600000}`
1. developer message: the model's `base_instructions` (25,933 chars, taken from the catalog entry `model_messages.instructions_template`): persona, writing style, commentary/final-answer channels, rules for autonomy, frontend guidance, coding style, skills usage rules, plugin/app rules.
2. developer message with 3 parts: `<skills_instructions>` (skill roots table `r0=<CODEX_HOME>/skills/.system`, one line per skill `- name: description (file: r0/<name>/SKILL.md)`), `<permissions instructions>` (sandbox mode, escalation rules, prefix_rule guidance), `<collaboration_mode>` (Default or Plan).
3. developer message: `<multi_agent_role>` (agent is `/root`, 4 concurrency slots, canonical task paths).
4. developer message: `<multi_agent_mode>` (explicit-request-only delegation).
5. user message: `# AGENTS.md instructions for <cwd>` + `<INSTRUCTIONS>...</INSTRUCTIONS>` (project doc, up to `project_doc_max_bytes`), then `<environment_context>` with `<cwd>`, `<shell>`, `<current_date>`, `<timezone>`, `<filesystem><workspace_roots>`, `<permission_profile type="managed"><file_system type="restricted"><entry access="read"><special>:root</special>`.
6. user message: the prompt text.

Why a single `exec` tool: the bundled catalog entries have `tool_mode: "code_mode_only"` **[O]** (all models checked: first entry `gpt-6.2-sol`), so the model writes JavaScript that calls nested tools on a global `tools` object (V8 isolate hosted by `codex-code-mode-host.exe`). The `code_mode_only` feature flag itself prints false, so catalog-driven mode overrides the flag **[I]**. Nested tools exposed in `exec` in this run **[O]**: `apply_patch(input: string)`, `exec_command(args)`, `write_stdin(args)`, `view_image({path})`, `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`, `clock__curr_time`, plus MCP tools as `mcp__<server>__<tool>`.

`exec` tool description, helpers **[O]**: `exit()`, `text()`, `image()`, `audio()`, `generatedImage()`, `store(key,value)` / `load(key)` (state across `exec` calls), `notify()`, `setTimeout/clearTimeout`, `ALL_TOOLS` (`{name, description}[]`), `yield_control()`. Optional first-line pragma `// @exec: {"yield_time_ms":10000,"max_output_tokens":1000}`. Defaults: yield 30000 ms, 10000 output tokens. Grammar (lark): `start: pragma_source | plain_source; PRAGMA_LINE: /[ \t]*\/\/ @exec:[^\r\n]*/; SOURCE: /[\s\S]+/`. No Node, no fs, no network, no console. `wait{cell_id, yield_time_ms?, max_tokens?, terminate?}` resumes a yielded cell ("Script running with cell ID ...").

Non-code-mode catalog fields **[O]** (`shell_type: "unified_exec"`, `apply_patch_tool_type: "freeform"`, `web_search_tool_type: "text_and_image"`, `supports_search_tool: true`, `use_responses_lite: true`) say the plain-tool path exposes `exec_command`/`write_stdin` (unified exec) and a freeform `apply_patch` custom tool directly, plus `web_search` and `view_image`. `update_plan` exists as a config toggle under `[tools]` and `turn/plan/updated` **[S/O]**.

### 3.2 Tool schemas (verbatim from prompt input) **[O]**

`exec_command(args)`:
```
cmd: string                      // shell command
justification?: string           // approval question when sandbox_permissions=require_escalated
login?: boolean                  // default true (-l/-i semantics)
max_output_tokens?: number       // default 10000
prefix_rule?: string[]           // only with require_escalated, e.g. ["git","pull"]
sandbox_permissions?: "use_default" | "require_escalated"
shell?: string                   // default user's shell
tty?: boolean                    // PTY vs pipes
workdir?: string                 // default turn cwd
yield_time_ms?: number           // default 10000; Windows effective 10000-30000
-> { chunk_id?, exit_code?, original_token_count?, output, session_id?, wall_time_seconds }
```
`write_stdin(args)`: `{session_id: number, chars?: string, max_output_tokens?, yield_time_ms?}` (non-empty writes default 250 ms, cap 30000; empty polls wait 5000-300000 ms) returning the same shape as `exec_command`.
`view_image({path}) -> {image_url}` (data URL). `list_mcp_resources({server?, cursor?})`, `list_mcp_resource_templates({server?, cursor?})`, `read_mcp_resource({server, uri})`.
`request_user_input{questions[1..3]{id, header(<=12 chars), question, options[2..3]{label, description}}}` (Plan mode). `request_user_input_async{questions[]{title, options?[]}}` returns immediately; the answer arrives later as a new user message. `send_message_to_user_async{message}`.
`wait{cell_id, max_tokens?, terminate?, yield_time_ms?}`.
Windows guidance text injected into the `exec_command` description: do not mix shells for destructive FS ops, verify absolute targets before recursive delete/move, `Start-Process -WindowStyle Hidden` for background helpers.

Unified exec semantics **[O/I]**: a command that runs longer than `yield_time_ms` returns `session_id`; the model polls or writes with `write_stdin`; `background_terminal_max_timeout` default 300000 ms; app-server exposes `thread/backgroundTerminals/{list,clean,terminate}`; slash commands `/ps` and `/stop`.

### 3.3 `apply_patch` **[O/S]**

- Freeform custom tool (no JSON wrapping). Envelope observed in error strings: first line must be `*** Begin Patch`; valid hunk headers `*** Add File: {path}`, `*** Delete File: {path}`, `*** Update File: {path}` (optionally followed by `*** Move to: {path}` **[I]**), closing `*** End Patch` **[I]**. Update hunks use `@@` context markers with ` `/`-`/`+` lines **[I]**.
- Result to UI: `fileChange{changes[{path, kind, diff}], status}` and streaming `item/fileChange/patchUpdated`, `item/fileChange/outputDelta`. `FileChange` legacy: `add{content}`, `delete{content}`, `update{unified_diff, move_path}`.
- Needs approval via `item/fileChange/requestApproval{itemId, reason?, grantRoot?}` -> `accept|acceptForSession|decline|cancel` when outside writable roots or policy requires it.
- Env `CODEX_APPLY_PATCH_PRESERVE_LINE_ENDINGS` exists (flag `apply_patch_preserve_line_endings` is "removed", i.e. now always on) **[S/O]**.
- `codex apply <TASK_ID>` is a different thing: it `git apply`s a cloud-task diff.

### 3.4 Other built-in capabilities **[O flags]**

`web_search` (modes `disabled|cached|indexed|live`; `--search` forces live), `image_generation`, `view_image`, `browser_use` / `in_app_browser` / `computer_use` (desktop-centric), `goals` (`thread/goal/{set,get,clear}`, `/goal`), `memories` (off by default), `hooks`, `skills`, `plugins`, `apps` (connectors), `multi_agent_v2` (off; bundled models declare `multi_agent_version: "v2"`), `sleep_tool`, `tool_suggest`, `request_permissions_tool` (under development), `unified_exec_tty`.

## 4. Sandbox and permissions

- **Modes [O]**: `read-only`, `workspace-write`, `danger-full-access` (CLI `-s`, config `sandbox_mode`). Protocol `SandboxPolicy`: `dangerFullAccess`, `readOnly{networkAccess?}`, `externalSandbox{networkAccess?}`, `workspaceWrite{writableRoots[], networkAccess?, excludeSlashTmp?, excludeTmpdirEnvVar?}`.
- **Permission profiles [O/S]**: named profiles (`default_permissions`, `-P/--permission-profile`, `permissions` on `turn/start`, `permissionProfile/list`, `active_permission_profile`). Environment context renders `<permission_profile type="managed"><file_system type="restricted"><entry access="read"><special>:root</special>`. Access modes `read|write|deny`; path entries can be `Path`, `GlobPattern{pattern}`, or `Special{value}`. Network: `network_access`, a managed **network proxy** (`network_proxy` experimental) with `allowedDomains`, `deniedDomains`, `reviewDomains`, `unixSockets`, `allowLocalBinding`, HTTP/SOCKS ports, credential broker (`credential_masking`), `CODEX_SANDBOX_NETWORK_DISABLED=1` in child env.
- **Windows [O/S]**: help says `codex sandbox` runs "under Windows restricted token sandbox". Modes `[windows] sandbox = elevated|unelevated|mxc`. Helpers: `codex-windows-sandbox-setup.exe` (provisions accounts/ACLs/firewall rules; `windowsSandbox/setupStart`, `windowsSandbox/readiness`, `windowsSandbox/setupCompleted`, `windows/worldWritableWarning`), `codex-command-runner.exe` (spawns the confined process). `codex sandbox uninstall` removes legacy machine-wide accounts and network rules. Endpoint protection is detected and exclusions for signed `codex.exe`, setup, runner and code-mode-host are reported by `doctor` (string).
- **Linux/macOS [S]**: Landlock (legacy flag `use_legacy_landlock`), bubblewrap (flag `use_linux_sandbox_bwrap`, removed/always on), macOS Seatbelt (`sandbox-exec`) *(not run here, I)*.
- **Approval policy [O]**: `AskForApproval = untrusted | on-request | never | granular{sandbox_approval, rules, skill_approval?, request_permissions?, mcp_elicitations}` (CLI `-a` exposes `on-request`, `never`; config also keeps legacy `on-failure`). Reviewer: `approvalsReviewer = user | auto_review | guardian_subagent` (`--approve-for-me` = auto review with workspace-write sandbox; model `codex-auto-review`; feature `guardian_approval`).
- **Escalation flow [O]**: a command run in the sandbox that fails for sandbox reasons is retried by the model with `sandbox_permissions: "require_escalated"` + `justification` (+ optional `prefix_rule`). The command string is split at `| && || ; ( ) $( )` and each segment is checked against rules; redirections, substitutions, env assignments, wildcards are not matched against rules (text in permissions instructions).
- **Approval request/response [O]**:
  - `item/commandExecution/requestApproval{threadId, turnId, itemId, command?, cwd?, commandActions?, reason?, additionalPermissions?, networkApprovalContext?, proposedExecpolicyAmendment?[], proposedNetworkPolicyAmendments?[], availableDecisions?[], approvalId?}` -> `{decision: accept | acceptForSession | {acceptWithExecpolicyAmendment:{execpolicy_amendment:string[]}} | {applyNetworkPolicyAmendment:{network_policy_amendment:{host,action allow|deny}}} | decline | cancel}`.
  - `item/fileChange/requestApproval` -> `accept|acceptForSession|decline|cancel`.
  - `item/permissions/requestApproval{cwd, permissions: RequestPermissionProfile, reason?}` -> `{permissions: GrantedPermissionProfile, scope?, strictAutoReview?}`.
  - Legacy v1 requests still defined: `applyPatchApproval`, `execCommandApproval` with `ReviewDecision = approved | approved_execpolicy_amendment{...} | approved_for_session | approved_mcp_policy_amendment | network_policy_amendment{...} | denied{rejection} | timed_out | abort`.
  - `serverRequest/resolved` notification closes a pending request.
- **Exec policy rules [O/S]**: Starlark-like `.rules` files, function `prefix_rule(pattern=[...], decision="allow"|..., justification?, match?, not_match?)`; user and project rules (`--ignore-rules` skips); an approved prefix becomes a persisted `prefix_rule(..., decision="allow")` (`ExecPolicyAmendment`). Prefix banned examples in prompt: `python3`, `python -`; never for `rm`; never with heredoc.
- **Project trust [O/S]**: `[projects."<path>"] trust_level`; `--trust` persists; untrusted projects ignore project `.codex/config.toml` and hooks *(I)*; MCP commands outside the sandbox need trust.
- **Hooks [O]**: events `preModelRequest, postModelRequest, preToolUse, permissionRequest, postToolUse, preCompact, postCompact, sessionStart, sessionEnd, userPromptSubmit, subagentStart, subagentStop, stop, interrupt`; handler types `command | mcpTool | prompt | agent`; trust status per hook; `hook/started`, `hook/completed` notifications; `hooks/list`.

## 5. Server-to-client requests (complete list) **[O]**

`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`, `item/tool/requestUserInput`, `mcpServer/elicitation/request` (modes `form`, `url`, `openai/form`, `openai/userVerification`; reply `{action: accept|decline|cancel, content?}`), `item/tool/call` (dynamic tools registered by the client in `thread/start.dynamicTools`), `account/chatgptAuthTokens/refresh`, `attestation/generate`, `currentTime/read`, `applyPatchApproval`, `execCommandApproval`.

## 6. Sessions, rollouts, resume, fork

- **Storage [S]**: files named `rollout-*.jsonl` (also compressed `.jsonl.z...`), directories `sessions/` and `archived_sessions/`, `history.jsonl` (prompt history, `[history] persistence = save-all`), SQLite DBs `state_*.sqlite` and `logs_2.sqlite` (tables mentioning threads, goals, memories, queue, thread_history). The state DB is an index; a "state db discrepancy / stale_db_path" repair path exists, so the rollout file is the source of truth. A rollout "must start with session metadata" else error `does not start with session metadata` / `response_before_metadata` / `missing_metadata`.
- **Rollout line tags [S]**: `session_meta`, `response_item`, `event_msg`, `turn_context`, `compacted`. Field-level layout not captured (no session files readable in this environment, see unknowns). **[I]** each line is `{"timestamp": ISO8601, "type": <tag>, "payload": {...}}`, with payload for `response_item` equal to a `ResponseItem` from section 2.
- **History modes [O]**: `legacy` (single jsonl) vs `paginated` (`thread/turns/list`, `thread/items/list`, `thread/items/read`); `codex migrate-rollouts` converts. `rollout/compress` request exists.
- **Thread object [O]**: `{id, sessionId, forkedFromId?, parentThreadId?, attachedToThreadId?, name?, preview, cwd, path?, source, threadSource?, modelProvider, model?, reasoningEffort?, cliVersion, createdAt, updatedAt, recencyAt, gitInfo?, ephemeral, status notLoaded|idle|systemError|active{activeFlags}, projectId, section, agentNickname?, agentRole?, turns[]}`.
- **Session sources [O]**: `cli | vscode | exec | mcp | custom | internal | subagent | unknown`.
- **Resume [O]**: `thread/resume{threadId | path | history[], overrides..., excludeTurns?, initialTurnsPage?}`. CLI: picker by default (`--all` to disable cwd filter, `--include-non-interactive`), `--last`, id or name. TUI asks which cwd to use when current and saved differ (`resume_cwd` setting).
- **Fork [O]**: `thread/fork{threadId, lastTurnId?, beforeTurnId?, attachToSource?, ephemeral?, ...overrides}`; TUI `/fork`, `/side` (temporary fork), `codex exec fork`.
- Other thread ops [O]: `thread/archive|unarchive|delete`, `thread/name/set`, `thread/metadata/update`, `thread/compact/start`, `thread/revert`, `thread/shellCommand` (the `!cmd` composer escape), `thread/inject_items`, `thread/search`, `thread/list` (filters: cwd, archived, source kinds, providers, search term, sort), `thread/read`, `thread/loaded/list`, goals, attachments, projects/sections (desktop sidebar).

## 7. MCP

- **Client [O]**: stdio (`command,args,env,env_vars,cwd`) and streamable HTTP (`url`, bearer env var, static or env headers, headers helper). OAuth login with `auto|cimd|dcr` client registration, scopes, `oauth_resource`, callback port/url, credentials store `auto|file|keyring`. Per-server `enabled`, `required`, `startup_timeout_sec`, `tool_timeout_sec`, `enabled_tools`, `disabled_tools`, per-tool approval mode `auto|writes|approve`, `supports_parallel_tool_calls`. Tool naming in code mode: `mcp__<server>__<tool>`.
- **Runtime API [O]**: `mcpServerStatus/list`, `mcpServer/oauth/login`, `config/mcpServer/reload`, `mcpServer/resource/read`, `mcpServer/tool/call`, `mcpServer/event/stream/{start,stop}`, notifications `mcpServer/startupStatus/updated`, `mcpServer/oauthLogin/completed`, `item/mcpToolCall/progress`. Resources exposed to the model via `list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`.
- **Elicitation [O]**: `mcpServer/elicitation/request`; flags `tool_call_mcp_elicitation`, `auth_elicitation` stable.
- **Server mode**: `codex mcp-server` is **not** a subcommand in 0.170.0 (absent from help). The binary does carry `CODEX_MCP_PROTOCOL_VERSION`. Codex-as-MCP-server is available through the app server only **[I]**.
- Suggested install of docs MCP seen in tips: `codex mcp add openaiDeveloperDocs --url https://developers.openai.com/mcp`.

## 8. Skills, plugins, marketplaces

- **Skill file [O]**: directory with `SKILL.md` (frontmatter `name`, `description`; extra `agents/openai.yaml` interface/dependencies **[I]**). `SkillMetadata{name, description, shortDescription?, enabled, path, scope user|repo|system|admin, pluginId?, interface?, dependencies?}`. Listing is injected into the prompt as `- name: description (file: <alias>/<name>/SKILL.md)` with a roots table (aliases `r0`...). The model reads `SKILL.md` itself on demand (progressive disclosure). Roots **[S]**: `$CODEX_HOME/skills` (system skills in `.system`: `imagegen`, `openai-docs`, `skill-creator`, `skill-installer` in this run **[O]**), `.agents/skills` in repo/user, plugin-provided skills named `plugin_name:skill`. Client calls `skills/list`, `skills/extraRoots/set`, `skills/config/write`; notification `skills/changed`. User invokes with `$name` mention or `UserInput.skill`; TUI `/skills`.
- **Plugins [O]**: bundle skills, MCP servers and apps. Manifest `.codex-plugin/plugin.json` **[S]**. Sources `local | git{url,path,refName,sha} | npm{package,registry,version} | remote`. API: `plugin/{list,search,installed,read,install,uninstall,reconcile,skill/read,share/*}`, `marketplace/{add,remove,upgrade}`. Install policy and auth policy fields exist.
- **Apps/connectors [O]**: `app/list|read|installed`, mention syntax `[$app-name](app://{connector_id})`, plugin mention `[@plugin-name](plugin://{plugin_id})`.
- **AGENTS.md [O/S]**: discovered from project root (markers `project_root_markers`, default `.git`) down to cwd; per-dir `AGENTS.override.md` then `AGENTS.md`, then `project_doc_fallback_filenames`; total budget `project_doc_max_bytes` (32768) with a "byte budget was exhausted" truncation message. `/init` creates one.

## 9. Models and providers

- **Catalog [O]** (`codex debug models --bundled`, 14 models): `gpt-6.2-sol` (500k ctx, default effort low, priority 1), `gpt-6.2-astra` (272k), `gpt-6-astra`, `gpt-6.1-sol` (500k), `gpt-6.1-terra` (500k), `gpt-6-sol`, `gpt-6-luna` (default medium), `gpt-5.6-sol|terra|luna`, `gpt-5.5` (medium), hidden `gpt-daybreak-blue-latest`, `gpt-daybreak-red-latest` (372k), `codex-auto-review` (hidden). Entry fields: `slug, display_name, description, default_reasoning_level, supported_reasoning_levels[{effort,description}], shell_type, visibility list|hide, supported_in_api, priority, additional_speed_tiers, service_tiers[{id: priority, name: Fast, description: "2x speed, increased usage"}], upgrade, model_messages{instructions_template}, default_reasoning_summary, support_verbosity, default_verbosity, apply_patch_tool_type, web_search_tool_type, truncation_policy, supports_image_detail_original, context_window, max_context_window, comp_hash, effective_context_window_percent, experimental_supported_tools, input_modalities, supports_search_tool, use_responses_lite, supports_reasoning_effort_updates, tool_mode, multi_agent_version, multi_agent_reasoning_effort, base_instructions`.
- Reasoning efforts seen: `low, medium, high, xhigh, max, ultra`. Summary: `auto|concise|detailed|none`. Verbosity: `low|medium|high`. Personality: `none|friendly|pragmatic`.
- **Providers [O/S]**: OpenAI (ChatGPT login or API key), `--oss` with `lmstudio`/`ollama`, custom `[model_providers.<id>]` with `base_url`, `env_key`, `wire_api`, retry and idle-timeout knobs, Amazon Bedrock (setup wizard `account/bedrock/*`), GCP (`account/gcp/setup`), gateway OAuth. `modelProvider/list|config/write|capabilities/read`.
- Rate-limit/usage: `account/rateLimits/read`, `account/usage/read`, `/usage`; model reroute notice `model/rerouted`.

## 10. `codex exec --json` event stream (JSONL on stdout) **[S]** names, **[I]** shapes

Event `type` values found as a contiguous table in `exec\src\lib.rs` strings: `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.started`, `item.updated`, `item.completed`, `error`. Fields: `thread_id`, `usage{input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens, reasoning_output_tokens}`, `item{id, type, ...}`.
Item `type` values: `agent_message{text}`, `reasoning{text}`, `command_execution{command, aggregated_output, exit_code, status in_progress|completed|failed|declined}`, `file_change{changes[{path, kind add|delete|update}], status}`, `mcp_tool_call{server, tool, arguments, result{content, structured_content}|error{message}, status}`, `collab_tool_call{tool spawn_agent|send_input|wait|close_agent, sender_thread_id, receiver_thread_ids, prompt, agents_states{pending_init|running|interrupted|completed|errored|shutdown|not_found}, status}`, `web_search{query, action}`, `todo_list{items[{text, completed}]}`, `error{message}`.
Behavior **[O from help]**: `-o FILE` writes final message; `--output-schema FILE` constrains final response; stdin prompt handling; `--ephemeral`; `--skip-git-repo-check`; without `--json`, human output on stderr/stdout with `--color`.
Not verified: exact key order, whether `turn.completed` carries more fields (running exec needs auth and network, which this task excluded).

## 11. Slash commands (TUI)

**[S]** from the command table in `tui\src`. Names present in the binary: `init, compact, recap, goal, side, btw, export, raw, mention, daemon, cd, pwd, usage, debug-config, statusline, pets, logout, rollout, ps, test-approval, debug-m-drop, debug-m-update, ide, vim, setup-default-sandbox, import, worktree, app`. Descriptions in the binary, mapped by me **[I]** to the likely names:

| Command | Description (verbatim) |
|---|---|
| `/model` | choose what model and reasoning effort to use |
| `/permissions` | choose what Codex is allowed to do |
| `/keymap` | remap TUI shortcuts |
| `/vim` | toggle Vim mode for the composer |
| `/setup-default-sandbox` | set up elevated agent sandbox |
| `/experimental` | toggle experimental features |
| (auto-review) | approve one retry of a recent auto-review denial |
| `/memories` | configure memory use and generation |
| `/skills` | use skills to improve how Codex performs specific tasks |
| `/import` | import setup, this project, and recent chats from Claude Code |
| `/hooks` | view and manage lifecycle hooks |
| `/review` | review my current changes and find issues |
| `/rename` | rename the current thread |
| `/new` | start a new chat during a conversation |
| `/archive` | archive this session |
| `/delete` | permanently delete this session |
| `/resume` | resume a saved chat |
| `/fork` | fork the current chat |
| `/worktree` | start or continue a conversation in a new worktree |
| `/app` | continue this session in the Desktop app |
| `/init` | create an AGENTS.md file with instructions for Codex |
| `/compact` | summarize conversation to prevent hitting the context limit |
| `/recap` | summarize the current conversation now |
| `/plan` | switch to Plan mode |
| `/voice` | start or stop voice; use /voice settings to choose a voice |
| `/goal` | set or view the goal for a long-running task |
| `/agent` | open the agent command center (also "switch between this session's subagents") |
| `/side`, `/btw` | start a side conversation |
| `/copy` | copy the last response or part of it |
| `/export` | export the conversation as markdown |
| `/raw` | toggle raw scrollback mode for copy-friendly terminal selection |
| `/diff` | show git diff (including untracked files) |
| `/mention` | mention a file |
| `/status` | show current session configuration and token usage |
| `/daemon` | Manage the local background server |
| (warnings) | view retained warnings and diagnostic details |
| `/cd` | change the current working directory |
| `/pwd` | show the current working directory |
| `/usage` | view account usage or use a usage limit reset |
| `/debug-config` | show config layers and requirement sources for debugging |
| `/title` | configure which items appear in the terminal title |
| `/statusline` | configure which items appear in the status line |
| `/theme` | choose a syntax highlighting theme |
| `/pets` | choose or hide the terminal pet |
| `/mcp` | list MCP tools; use /mcp verbose or /mcp login <name> |
| `/apps` | manage apps |
| `/plugins` | browse plugins |
| `/logout` | log out of Codex |
| `/quit`, `/exit` | exit Codex |
| `/feedback` | send logs to maintainers or save a ZIP |
| `/rollout` | print the rollout file path |
| `/ps` | list background terminals |
| `/stop` | stop all background terminals |
| `/clear` | clear the terminal and start a new chat |
| `/ide` | include current selection, open files, and other context from your IDE |
| `/daybreak` | turn Daybreak on or off |
| (custom prompts) | run or save reusable prompts and slash commands |
| `/test-approval`, `/debug-m-*` | debug only ("DO NOT USE") |

Exact names for rows without a name in the binary list are guesses from the tips text (tips confirm `/new`, `/feedback`, `/model`, `/permissions`, `/review`, `/skills`, `/status`, `/statusline`, `/fork`, `/side`, `/init`, `/mcp`, `/rename`, `/keymap`, `/copy`, `/vim`, `/import`, `/hooks`, `/archive`, `/worktree`, `/recap`, `/voice`).
Composer escapes **[S]**: `!cmd` runs a shell command (`thread/shellCommand`), `@` file mention (fuzzy file search sessions `fuzzyFileSearch/*`), `/` command popup (Tab autocompletes), `Esc` on empty composer steps back to edit last message, `Ctrl+V` pastes an image.

## 12. TUI layout and keybindings

- **Layout [S/I]**: alternate-screen app (disable with `--no-alt-screen` or `tui.alternate_screen`), transcript area (scrollback, optional fullscreen transcript and collapse of turn details), bottom composer (multiline, Vim optional, paste-burst detection), status line under the composer (configurable items, model/branch/context), terminal title items, tooltips/tips line, optional terminal "pet", optional sidebar (`sidebar_width_percent`), panes with divider/zoom commands (`tui_workspace`, experimental), agents overview (grouping, search, new worktree, rename, archive, hide). Overlays: model picker, permission picker, resume picker with transcript preview, settings dialog ("Type to search settings": theme, animations, tips, status line, notifications, keymap, vim, paste detection, recaps, resume cwd, model providers, clipboard), approval dialog, pager (`/diff`, transcript).
- **Notifications [S]**: `tui.notification_method` and `notification_condition` (`unfocused|always`), plus `notify` program in top-level config.
- **Keymap contexts and actions [S]** (config path `tui.keymap.<context>.<action>`; presets via `tui.keymap.presets`; leader key `global.leader`): `global.*` (`open_agents, change_host, focus_sidebar_content, hide_pane, sidebar_up, focus_pane_left, minimize_pane_width, equalize_pane_widths, move_divider_left, toggle_pane_zoom, open_transcript, find_transcript, select_transcript, focus_activity, open_external_editor, copy, clear_terminal, toggle_vim_mode, toggle_fast_mode, toggle_raw_output, toggle_side_conversation`), `chat.*` (`open_presets, toggle_voice, toggle_voice_mute, interrupt_turn, decrease_reasoning_effort, increase_reasoning_effort, previous_permission_mode, next_permission_mode, edit_queued_message, prompt_stack_back, skip_question`), `composer.*` (`submit, queue, toggle_shortcuts, history_search_previous, history_search_next`), `editor.*` (`insert_newline, move_left/right/up/down, move_word_left/right, move_line_start/end, delete_backward/forward, delete_backward_word/forward_word, kill_line_start, kill_whole_line, kill_line_end, yank`), `vim_normal.*`, `vim_operator.*`, `vim_text_object.*`, `vim_search.*`, `pager.*` (`scroll_up, page_up, half_page_up, jump_top, close, find`), `agents.*` (`search, new_worktree, rename, archive, hide, toggle_grouping`), `approval.*` (`open_thread, approve_for_session, deny, cancel`), `list.*` (`move_down, cancel, move_right, page_down, jump_bottom`), plus fixed bindings (`interrupt_or_quit, quit, paste_image, cycle_collaboration_mode, previous_agent, next_agent, slash_command, shell_command, file_paths, connector_mentions, backtrack`). **Default key chords were not recovered**; they live in a default-keymap table that is not plain strings. Known from tips: `Esc` (edit previous message), `Ctrl+V` (paste image), `Tab` (autocomplete), `Enter` submit, `F8` appears next to `toggle_side_conversation`.

## 13. Account, auth, usage **[O]**

`account/read`, `account/login/start` (browser, device, api key, access token, chatgpt token), `account/login/cancel`, `account/logout`, `accountSession/list|switch`, rate limit read + reset credit, workspace messages. Credentials storage `file | keyring | auto | ephemeral` (default `file`; `secret_auth_storage` flag stable). Forced workspace and login method via config or requirements.

## 14. Direct-exec API (no model) **[O]**

`command/exec{command[], cwd?, env?, sandboxPolicy?, permissionProfile?, timeoutMs?, tty?, size?, streamStdin?, streamStdoutStderr?, outputBytesCap?, processId?}` + `command/exec/write|resize|terminate` + `command/exec/outputDelta`; `process/spawn|writeStdin|kill|resizePty` + `process/outputDelta|exited`; `fs/readFile|writeFile|createDirectory|getMetadata|readDirectory|remove|copy|watch|unwatch` + `fs/changed`. These back IDE clients and the desktop app.

## 15. Design choices for cybercoder **[D]** (not Codex facts)

1. Build the engine as a headless core with an app-server-style JSON-RPC surface (thread/turn/item + server requests for approvals). The TUI, `exec`, desktop and IDE become thin clients of it. This matches the observed structure and keeps `exec --json` a projection of the same item stream.
2. Persist sessions as append-only JSONL with `session_meta` first, then `response_item`/`event_msg`/`turn_context`/`compacted` lines. Keep an index DB optional and rebuildable.
3. Implement tools in the order: `exec_command`/`write_stdin` (PTY sessions with yield), `apply_patch` (freeform envelope), `update_plan`, `view_image`, MCP bridge, `web_search`. Treat "code mode" (single JS `exec`) as a later, model-specific option; the bundled catalog uses it but the unified-exec path is the baseline.
4. Gate every exec through (sandbox policy, approval policy, prefix rules) with the decision set `accept | acceptForSession | acceptWithExecpolicyAmendment | decline | cancel`.
5. Map Codex model slugs to cybercoder's provider routing only at the model-catalog layer (`slug, context_window, supported_reasoning_levels, tool_mode, truncation_policy`).
