# Implementation Plan: Codex clone (backend, codic desktop, cybercoder)

Repo: `D:/gptulternative/gptulternative`, branch `codex/codic-preview-foundation`, user's checkout (no worktree). Do not commit. Do not push. Pre-existing uncommitted changes in `backend/src/middleware/auth.js` and `backend/src/middleware/auth.api-key.test.js` belong to the user: leave them as they are.

Sources: `docs/codex-re/desktop-ipc-and-architecture.md`, `desktop-screens-and-settings.md`, `desktop-unknowns.md`, `cli-agent-loop-tools-sandbox.md`, `cli-commands-and-flags.md`, `cli-config-reference.md`, `cli-unknowns.md`, `.agents/tasks/codex-clone/setup.md`. Section numbers below (for example "screens §5") refer to those files.

## 0. Decisions

### 0.1 Architecture: copy the Codex process topology

Codex Desktop is a thin Electron client of `codex app-server`, a JSON-RPC 2.0 server on stdio (methods `thread/*`, `turn/*`, `item/*`, approvals sent as server-to-client requests). The Codex TUI is a client of the same server. We copy that shape:

```
backend (Express, /api/v1/coder/*)  <- HTTPS + SSE, model gateway only, never runs tools
        ^
        | CodevaResponsesProvider (or a direct provider from [model_providers])
cybercoder app-server  (Node, stdio JSON-RPC, Codex method names; owns threads, rollouts, tools, approvals, config)
        ^                                   ^
codic desktop (Electron main spawns it)     cybercoder CLI: TUI, `exec`, `resume`, `fork`, `mcp`, ...
```

- One agent implementation, in `cybercoder/packages/app-server`. Codic and the CLI are both clients.
- Codic main spawns the app-server as a child process: `process.execPath` with `ELECTRON_RUN_AS_NODE=1` running `dist/main/app-server.js` (an extra electron-vite main entry that bundles the cybercoder package through an alias). The CLI runs the same code through an in-memory transport for the TUI and `exec`, and through stdio for `cybercoder app-server`.

### 0.2 Codic: rewrite the renderer and the runtime path, keep the tested main-process utilities

Rewrite, with these reasons:
- `src/renderer/App.tsx` is a single 174 KB component and `styles.css` is 132 KB. Both are built around the old `CodicRuntimeEvent` stream (`run_started`, `agent_event`, `run_finished`). Codex screens map 1:1 to `thread`/`turn`/`item` objects, so nearly every component would change anyway.
- `src/main/runtime-bridge.ts` runs the agent in-process with one run per app. Codex runs many threads in a separate process.

Keep (they are small, tested, and still needed): `src/shared/authHandoff.ts`, `src/shared/buildFlags.ts`, `src/main/updateFeed.ts`, `src/main/device-platform.ts`, `src/main/contextFiles.ts`, `src/main/project-access.ts`, `src/main/companionActivity.ts`, `src/main/companionWindow.ts`, `src/renderer/PetWindow.*`, `src/renderer/CompanionModel3D.tsx`, `src/renderer/companionEntry.tsx`, the xterm/node-pty logic in `TerminalPanel.tsx` and in `index.ts`, the auth/session/updater/menu code in `src/main/index.ts`, `src/main/local-store.ts` (still holds projects, schedules, and old task history), `electron.vite.config.ts`, the `package.json` build config, and `assets/`.

Delete after the replacement is in place: `src/renderer/App.tsx`, `styles.css`, `ModelPicker.*`, `ProjectPicker.*`, `DiffReviewPanel.tsx`, `ComposerAddMenu.*`, `TaskRecoveryNotice.*`, `workspaceRestore.*`, `appPreferences.*`, `responsiveLayout.test.ts`, `src/main/runtime-bridge.*`, `src/main/history.*`, `src/main/task-ownership.*`, and the matching members of `src/shared/contracts.ts`. Every one is replaced by a new file listed in section B.

The sign-in gate stays: Codic still requires a Codeva session (README "Current preview boundary").

### 0.3 Out of scope, with no placeholder UI

These need the ChatGPT cloud, special hardware, or OS services we don't have: the ChatGPT chat/Work modes, Codex Cloud tasks, voice and dictation, the in-app browser sidebar, computer use, Codex Micro, Chronicle, Appshots, Teams, billing, parental controls, remote control pairing, SSH remotes, and MCP Apps UI frames. Their routes and settings slugs are **not rendered** at all. No fake toggles and no "coming soon" pages. The existing pet companion window stays as it is.

### 0.4 Environment constraints (verified during planning)

- **No network to the npm registry.** `npm view` hangs and corepack cannot download pnpm 8.15.0. Do not add npm dependencies. New code in `cybercoder/packages/app-server` uses **Node built-ins only**, so it needs no install or workspace linking.
- `corepack pnpm ...` fails offline. For cybercoder, use the binaries that are already installed: `packages/cli/node_modules/.bin/tsx.CMD`, `tsup.CMD`, and `tsc.CMD`, plus `packages/codic-runtime/node_modules/.bin/tsx.CMD`.
- Use `npm.cmd` (PowerShell blocks `npm.ps1`).
- In the planner's OS sandbox, `node` test runners failed with `EPERM lstat 'D:\'` (vitest, tsx), and `npm.cmd test` in backend ran past 400 s without finishing. The coder session must run tests with whatever permission the host grants. If the EPERM persists, record it in the findings. Do not report tests as passing unless they ran.
- No TOML, markdown, diff, or router library is installed in codic or cybercoder. Write small in-house implementations, each with unit tests, for the subset we use.

### 0.5 API contract

#### 0.5.1 Backend HTTP: new router `/api/v1/coder`, used by both clients

Auth is `requireAuth` from `backend/src/middleware/auth.js`. It accepts a Supabase JWT (Codic) or a Codeva API key as `Bearer` (CLI, sets `req.user.viaApiKey`). Every response sets `Cache-Control: no-store`. Errors use the form `{error:{code,message}}` and never contain provider names, keys, or key counts.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | No auth. `{ok:true, version}` |
| GET | `/models` | Catalog: `{models: ModelInfo[], defaultModel}`. `ModelInfo = {slug, displayName, description, tier, locked, contextWindow, maxOutputTokens, supportsTools, supportsParallelToolCalls, supportedReasoningEfforts: ('none'|'minimal'\|'low'\|'medium'\|'high'\|'xhigh')[], defaultReasoningEffort, supportsReasoningSummaries, inputModalities: ('text'\|'image')[], visibility:'list'\|'hide'}` |
| GET | `/account` | `{user:{id, email?, plan, viaApiKey}, limits:{requestsPerHour, requestsUsedThisHour?, monthlyTokens:{limit, used, remaining, resetsAt}}}`. Backs `account/read` and `account/rateLimits/read` |
| GET | `/providers` | `{providers:[{id, displayName, configured:boolean, status:'ok'\|'degraded'\|'down'\|'unknown', lastCheckedAt}]}`. No key counts |
| POST | `/responses` | Streams one model sample (SSE). Shape below |
| POST | `/compact` | Non-streaming summary of a history for context compaction: `{model, input: Item[], instructions?}` → `{summary, usage}` |
| POST | `/web-search` | `{query, maxResults?<=10}` → `{results:[{title,url,snippet}]}` through `src/utils/webSearch.js` |

`POST /responses` request (strict zod schema; same size caps as `codic.routes.js`: 240 000 message characters, 64 tools, 96 000 tool-schema characters):
```json
{ "model": "auto", "instructions": "string<=64000",
  "input": [ {"type":"message","role":"user|assistant|developer|system","content":"string | [{type:'input_text',text}|{type:'input_image',image_url}]"},
             {"type":"function_call","call_id":"..","name":"..","arguments":"json string"},
             {"type":"function_call_output","call_id":"..","output":"string"},
             {"type":"reasoning","summary":[{"type":"summary_text","text":".."}]} ],
  "tools": [{"type":"function","name":"..","description":"..","parameters":{}}],
  "tool_choice": "auto|none|required", "parallel_tool_calls": true,
  "reasoning": {"effort":"low","summary":"auto|concise|detailed|none"},
  "text": {"verbosity":"low|medium|high"}, "max_output_tokens": 8192,
  "temperature": 0.4, "prompt_cache_key": "thread id (ignored if unsupported)" }
```
SSE events (`data: <json>\n\n`, each object has a `type` field):
- `response.created` `{response:{id, model, provider_family}}`
- `response.output_text.delta` `{item_id, delta}`
- `response.reasoning_summary_text.delta` `{item_id, delta}` (only when the upstream returns reasoning)
- `response.output_item.done` `{item: {type:'message', id, role:'assistant', content:[{type:'output_text', text}]} | {type:'function_call', id, call_id, name, arguments}}`. Tool calls are validated against the request's tools as in `codic.routes.js` `flushToolCalls`.
- `response.completed` `{response:{id, status:'completed'|'incomplete', incomplete_details?, usage:{input_tokens, output_tokens, reasoning_output_tokens?, cached_input_tokens?, estimated:boolean}}}`
- `response.failed` / `error` `{error:{code, message}}`, with codes `RATE_LIMITED`, `QUOTA_EXCEEDED`, `MODEL_LOCKED`, `INVALID_TOOL_CALL`, `INVALID_TOOL_ARGUMENTS`, `PROVIDER_UNAVAILABLE`, `UPSTREAM_INCOMPLETE`, `TURN_FAILED`

Pre-stream HTTP errors are 400 (validation), 401, 403 (`MODEL_LOCKED`), and 429 (`RATE_LIMITED`/`QUOTA_EXCEEDED`, with `Retry-After` where known). The existing `/api/v1/codic/turns` and `/api/v1/codic/models` keep their current wire format, because installed Codic 0.1.x builds use them.

#### 0.5.2 Local protocol: cybercoder app-server, JSON-RPC 2.0 over newline-delimited JSON (cli §1–§6)

The method names, params, and notification names are copied from Codex wherever we implement them. Implemented set:
- Handshake: `initialize{clientInfo, capabilities{experimentalApi?, optOutNotificationMethods?}}` → `{serverInfo{name:'cybercoder-app-server', version}, codexHome}`, then the `initialized` notification.
- Threads: `thread/start`, `thread/resume`, `thread/fork`, `thread/read`, `thread/list` (filters: cwd, archived, searchTerm, sort, cursor/limit), `thread/loaded/list`, `thread/archive`, `thread/unarchive`, `thread/delete`, `thread/name/set`, `thread/compact/start`, `thread/rollback` (drop the last N turns), `thread/shellCommand`.
- Turns: `turn/start`, `turn/steer`, `turn/interrupt`.
- Config and catalog: `config/read`, `config/value/write`, `config/batchWrite`, `model/list`, `modelProvider/list`, `permissionProfile/list` (read-only, workspace-write, full-access), `collaborationMode/list` (default, plan), `experimentalFeature/list`.
- Account: `account/read`, `account/rateLimits/read`, `account/login/start` (API key form only), `account/logout`.
- MCP (section C): `mcpServerStatus/list`, `config/mcpServer/reload`, `mcpServer/tool/call`.
- Skills (section C): `skills/list`, `skills/config/write`.
- Hooks (section C): `hooks/list`.
- Files and search: `fs/readFile`, `fs/readDirectory`, `fuzzyFileSearch/sessionStart|sessionUpdate|sessionStop`, `command/exec`.
- Review and git: `gitDiffToRemote`/`review/start` (section C).
- Notifications: `thread/started`, `thread/status/changed`, `thread/name/updated`, `thread/archived`, `thread/unarchived`, `thread/deleted`, `thread/compacted`, `thread/tokenUsage/updated`, `turn/started`, `turn/completed`, `turn/plan/updated`, `turn/diff/updated`, `item/started`, `item/completed`, `item/agentMessage/delta`, `item/reasoning/summaryTextDelta`, `item/commandExecution/outputDelta`, `item/fileChange/outputDelta`, `item/mcpToolCall/progress`, `account/updated`, `account/rateLimits/updated`, `mcpServer/startupStatus/updated`, `skills/changed`, `serverRequest/resolved`, `error`.
- Server-to-client requests: `item/commandExecution/requestApproval` → `{decision: accept|acceptForSession|decline|cancel}`; `item/fileChange/requestApproval` (same decisions); `item/tool/requestUserInput` (plan mode `request_user_input`); `account/accessToken/read` → `{accessToken|null}`. The last one is a cybercoder addition: Codic answers it from its stored session, so tokens never pass through env vars, argv, or logs. It mirrors Codex's `account/chatgptAuthTokens/refresh`.
- `ThreadItem` variants implemented: `userMessage`, `agentMessage{text, phase?}`, `reasoning{summary[], content[]}`, `plan{text}`, `commandExecution{command, cwd, commandActions[], status, aggregatedOutput, exitCode, durationMs, processId}`, `fileChange{changes[{path, kind, diff}], status}`, `mcpToolCall{server, tool, arguments, result?, error?, status, durationMs}`, `webSearch{query}`, `contextCompaction`, `enteredReviewMode`/`exitedReviewMode`. Shapes follow cli §2.1.
- An unknown method returns JSON-RPC error `-32601`. A request for a method in the Codex list that we don't implement also returns `-32601` with message "not supported by cybercoder". No fake success.

#### 0.5.3 Home, config, and storage (cli-config-reference)

- Home: `CYBERCODER_HOME`, default `~/.cybercoder`. Files: `config.toml`, `sessions/YYYY/MM/DD/rollout-<iso>-<threadId>.jsonl`, `archived_sessions/`, `history.jsonl`, `auth.json` (API key, file mode 0600, never logged), `skills/`, `rules/` (exec-policy prefix rules), `log/`.
- `config.toml` keys use Codex names: `model`, `model_provider`, `model_reasoning_effort`, `model_reasoning_summary`, `model_verbosity`, `approval_policy` (`untrusted|on-failure|on-request|never`), `sandbox_mode` (`read-only|workspace-write|danger-full-access`), `[sandbox_workspace_write] writable_roots, network_access`, `[model_providers.<id>] name, base_url, env_key, wire_api ('chat'|'responses'|'codeva'), query_params, http_headers, request_max_retries, stream_max_retries, stream_idle_timeout_ms`, `[profiles.<name>]`, `profile`, `[mcp_servers.<id>] command,args,env,cwd,url,bearer_token_env_var,enabled,startup_timeout_sec,tool_timeout_sec,enabled_tools,disabled_tools`, `[projects."<path>"] trust_level`, `[history] persistence`, `[tui] ...`, `project_doc_max_bytes` (32768), `project_doc_fallback_filenames`, `[features]`, `[hooks]`, `model_auto_compact_token_limit`, `web_search`, `[tools] web_search, view_image`, `[desktop]` (the Codic settings table, screens §6). The Codeva backend is the built-in provider `codeva` (`wire_api='codeva'`, `base_url` defaults to `CODEVA_API_BASE_URL` or `https://cybercli-api.onrender.com/api/v1`).
- Precedence follows Codex: CLI `-c key=value` > `--profile` > project `.cybercoder/config.toml` (trusted projects only) > user config > defaults.
- Rollout lines are `{"timestamp", "type": "session_meta"|"turn_context"|"response_item"|"event_msg"|"compacted", "payload"}`. The first line must be `session_meta` (cli §6).

### 0.6 Sandbox policy (stated honestly in UI and `/status`)

There is no OS-level sandbox on Windows in this plan. The AppContainer, firewall, and service design in desktop §6 is a later target. The `read-only` and `workspace-write` modes are enforced by **policy**:
- `apply_patch` and file writes are only allowed inside the writable roots (cwd plus `writable_roots`).
- `exec_command` runs without a prompt only when it matches the safe read-only command allowlist (reuse `isSafeReadOnlyCommand` from `cybercoder/packages/codic-runtime/src/runtime.ts`) or an approved `prefix_rule`. Everything else asks for approval, unless `approval_policy = never` combined with `danger-full-access`.
- With network access off, child processes get `CYBERCODER_SANDBOX_NETWORK_DISABLED=1`.
- `/status` and Codic's permissions menu show "Sandbox: policy (no OS isolation)".

## A. Backend (`backend/`, Node ESM, Express, node:test + supertest)

Build and test commands. There is no build step. Run targeted tests with `cd backend; node --experimental-test-module-mocks --test <files>`. Run the full suite with `npm.cmd test` (`node --experimental-test-module-mocks --test src/**/*.test.js`). Follow the mocking pattern in `src/routes/codic.routes.test.js` (`mock.module` for `../middleware/auth.js`, `../models/UsageAnalytics.js`, and the gateway).

- [ ] A1. Move the Codic turn plumbing into a shared module, with no behavior change.
      Move `modelCatalog`, `getModelCatalog`, `modelAliases`, `resolveModel`, the turn rate limiter, the quota check, `messageTokensEstimate`, and the tool-call delta accumulation/validation (`flushToolCalls` and the `tool_calls_delta` merge loop) out of `codic.routes.js` into `src/services/coder/turnCore.js`. Export `getCoderCatalog()`, `resolveCoderModel()`, `createTurnLimiter(prefix)`, `checkQuota(analytics, inputEstimate)`, `ToolCallAccumulator` (methods `add(delta)`, `flush(allowedNames)` that returns `{calls, errors}`), and `estimateTokens(messages)`. `codic.routes.js` imports them, and its responses stay byte-identical.
      Files: `backend/src/services/coder/turnCore.js` (new), `backend/src/routes/codic.routes.js`, `backend/src/services/coder/turnCore.test.js` (new).
      Verify: `node --experimental-test-module-mocks --test src/routes/codic.routes.test.js src/services/coder/turnCore.test.js` passes. The existing codic route tests are unchanged and still pass.

- [ ] A2. Gateway upgrade: real usage, reasoning deltas, and a safe `stream_options` retry.
      In `src/services/llm/gateway.js`, add a helper `createChatStream(client, params, { signal })`. It calls `client.chat.completions.create({...params, stream:true, stream_options:{include_usage:true}})`. On an HTTP 400 whose message mentions `stream_options`, it retries once without that field. Use the helper at the four streaming call sites (around lines 746, 861, 921, 1024). In each `for await` loop:
      - when `chunk.usage` is present, yield `{type:'usage', usage:{inputTokens: prompt_tokens, outputTokens: completion_tokens, reasoningTokens: completion_tokens_details?.reasoning_tokens, cachedTokens: prompt_tokens_details?.cached_tokens}, provider, model}`;
      - when `delta.reasoning_content` or `delta.reasoning` is a string, yield `{type:'reasoning', content}`.
      Accept an `effort` mapping: pass `reasoning_effort` only for routes whose `browserProvider(...)`/MODEL_MAP entry sets `supportsReasoningEffort:true`. Add that flag to the OpenAI and OpenRouter reasoning entries you can identify, and to no others. Before the change, grep every consumer of `llmGateway.complete` (`chat.routes.js`, `completions.routes.js`, `cli.routes.js`, `agent.routes.js`, `ide.routes.js`, `v1.routes.js`, `dossier`, `councilEngine.js`, `swarmOrchestrator.js`, `ModelOrchestrator.js`) and confirm that the new chunk types fall into an ignore branch. Where a consumer forwards unknown chunks to its clients, filter `usage`/`reasoning` there so existing clients see no change.
      Files: `backend/src/services/llm/gateway.js`, consumers that need a filter, `backend/src/services/llm/gatewayStream.test.js` (new; exercises `createChatStream` with a fake client: usage chunk, reasoning delta, a 400 `stream_options` retry, and abort).
      Verify: `node --experimental-test-module-mocks --test src/services/llm/gatewayStream.test.js src/routes/codic.routes.test.js src/routes/completions.extension.test.js src/routes/agent.routes.test.js src/services/llm/*.test.js` all pass.

- [ ] A3. Model capability catalog.
      Create `src/services/coder/catalog.js`, which builds `ModelInfo[]` (contract 0.5.1) from `getCoderCatalog()` plus a capability table keyed by the resolved upstream model (from `MODEL_MAP`/`browserProviderMap`/APINex):
      - `supportsTools` comes from `TOOL_CAPABLE_PROVIDERS` and `browserProvider(...).supportsTools`;
      - `contextWindow` comes from a table of known upstream models (Llama 3.3 70B 128k, Qwen2.5 72B 32k, Gemini 2.5 128k+, gpt-4o-mini 128k, codestral 256k, deepseek 64k), with a conservative 32 000 default for unknown ones;
      - `inputModalities` include `image` only for routes already handled by `multimodal.js`;
      - `locked` comes from the plan tiers, as in the current `/codic/models`.
      Files: `backend/src/services/coder/catalog.js`, `backend/src/services/coder/catalog.test.js`.
      Verify: `node --test src/services/coder/catalog.test.js` passes. Every catalog entry has every `ModelInfo` field, `auto` is the default, and locked flags match the plan tiers for `free` and `pro`.

- [ ] A4. Responses translation layer.
      Create `src/services/coder/responses.js` with:
      - `inputToChatMessages({instructions, input})`: developer/system → system with `_skip_inject:true`; `function_call` → assistant `tool_calls`; `function_call_output` → `tool`; `input_image` → the multimodal content parts that `normalizeMultimodalContent` accepts; reasoning items are dropped from upstream input.
      - `toolsToChatTools(tools)`.
      - `async *streamResponse({gatewayStream, allowedTools, responseId})`, which maps gateway chunks (`token`, `reasoning`, `tool_calls_delta`, `finish`, `usage`, `info`, `error`, `done`) to the SSE events in 0.5.1, using `ToolCallAccumulator`. `finish_reason=length` maps to `status:'incomplete'` with `incomplete_details:{reason:'max_output_tokens'}`. Usage falls back to the character estimate with `estimated:true` when the provider sent none.
      Files: `backend/src/services/coder/responses.js`, `backend/src/services/coder/responses.test.js`.
      Verify: `node --test src/services/coder/responses.test.js` passes. Covered cases: text, reasoning, two parallel tool calls, invalid tool name, truncated JSON arguments, length finish, provider error, missing `done`.

- [ ] A5. `/api/v1/coder` router, mounted in `server.js` after `/api/v1/codic`.
      Implement every endpoint in 0.5.1 with zod validation, `requireAuth`, the turn limiter (prefix `coder-turns`) on `/responses` and `/compact`, quota checks, usage tracking through `UsageAnalytics.trackUsage` (as in `codic.routes.js`), `streamLifetime(res)` for disconnects and abort, and heartbeats (an SSE comment `: ping` every 15 s) so Render's proxy does not cut idle streams.
      - `/compact` uses `llmGateway.completeNonStream` with a fixed summarization instruction.
      - `/providers` reads configuration from `browserProviders()`/`hasKeys()` and status from `keyPool` success/failure stats, mapped to ok/degraded/down/unknown, with no counts.
      - `/web-search` calls `src/utils/webSearch.js` (read it first and reuse its exported function).
      Make sure that `cors` in `server.js` allows no-origin requests (Electron main and the CLI send none). Read the existing CORS config and change nothing if it already does.
      Files: `backend/src/routes/coder.routes.js` (new), `backend/src/server.js`, `backend/src/routes/coder.routes.test.js` (new).
      Verify: `node --experimental-test-module-mocks --test src/routes/coder.routes.test.js` passes. Covered cases: 401 without auth; model list shape; a locked model gives 403; quota exhaustion gives 429; streamed text + tool call + `response.completed` with usage; client abort stops the gateway (the mocked generator sees `signal.aborted`); `/compact` returns a summary; `/providers` contains no key data (assert that no field name matches `/key|count/i`).

- [ ] A6. Provider/model matrix script, used by the later provider-matrix step.
      Create `backend/scripts/provider-matrix.js` (ESM; `import '../src/config/env.js'`). Options:
      - `--direct` (default): for each configured provider/model in `MODEL_MAP` + `browserProviders()` + APINex, run three probes through `llmGateway.complete` with `routePolicy` pinned to that provider (read how `routePolicy` is used before relying on it; if it cannot pin a provider, call the OpenAI client for that provider directly, using the `getClient` logic exported for this purpose). The probes are (a) "Reply with exactly OK", (b) a forced tool call to `echo{text}`, (c) a two-turn tool round-trip.
      - `--http <baseUrl>`: run the same probes through `POST /api/v1/coder/responses`, with the token taken from env `CODER_TEST_TOKEN`.
      - Each probe has a 20 s timeout and the script runs at most 4 probes concurrently.
      Each result records `{provider, model, probe, ok, latencyMs, usageReported, toolCallOk, error}`. Pass errors through `src/services/secretScanner.js` and also strip any `sk-`/`Bearer`/long base64-like tokens. Write the results to `.agents/tasks/codex-clone/provider-matrix.json` (outside `backend/`) and print a table. The script never prints env values. Add `"provider-matrix": "node scripts/provider-matrix.js"` to `backend/package.json` scripts. Leave the old `test_providers*.js` files in place.
      Files: `backend/scripts/provider-matrix.js`, `backend/package.json`.
      Verify: `node scripts/provider-matrix.js --help` prints usage. `node scripts/provider-matrix.js --direct --only groq --dry-run` lists the probes it would run without calling the network. A real run is the job of the provider-matrix step.

- [ ] A7. Contract doc and env docs.
      Write `backend/docs/coder-api.md`, a copy of contract 0.5.1 with curl examples. Add any new env var (for example `CODER_DEFAULT_MODEL`, `CODER_SSE_HEARTBEAT_MS`) to `backend/.env.example`, with comments and no values.
      Files: `backend/docs/coder-api.md`, `backend/.env.example`.
      Verify: `npm.cmd test` in `backend` (full suite). If it does not finish within 15 min, run all `src/routes/*.test.js` and `src/services/**/*.test.js` explicitly and record which files hang and why (for example, a mongodb-memory-server download blocked offline).

Acceptance checks for A:
1. `node --experimental-test-module-mocks --test src/routes/coder.routes.test.js src/routes/codic.routes.test.js src/services/coder/*.test.js src/services/llm/gatewayStream.test.js` passes.
2. `node src/server.js` starts locally (it may need `.env`; never print it), and `curl http://localhost:<PORT>/api/v1/coder/health` returns `{ok:true}`.
3. The SSE event names and fields match 0.5.1 exactly, so sections B and C build against this document.
4. No response or log line contains a provider key (reviewer greps the new code for `getKey(`/`process.env` and checks they are never logged).

## B. Codic desktop + the app-server core (`codic/desktop`, `cybercoder/packages/app-server`)

Commands. For codic: `cd codic/desktop; npm.cmd run typecheck; npm.cmd test` (vitest, jsdom available); `npm.cmd run build` (`electron-vite build && tsc --noEmit`). For the app-server: `cd cybercoder/packages/app-server; ..\cli\node_modules\.bin\tsx.CMD --test src/**/*.test.ts` and `..\cli\node_modules\.bin\tsc.CMD -p tsconfig.json --noEmit`.

The app-server core is built here because Codic needs it and the Codic loop runs before the cybercoder loop. Section C extends it.

- [ ] B1. Create the `cybercoder/packages/app-server` package skeleton: protocol types, JSON-RPC, and transports.
      - `package.json`: name `@cybercoder/app-server`, private, type module, scripts `test`/`typecheck` as above, **no dependencies**.
      - `tsconfig.json`: copy `packages/codic-runtime/tsconfig.json` (rootDir `../..`, paths for `@cybermind/providers` → `../providers/src/types.ts`).
      - `src/protocol/types.ts`: every type in contract 0.5.2 (requests, responses, notifications, server requests, `Thread`, `Turn`, `ThreadItem`, `UserInput`, `SandboxPolicy`, `AskForApproval`, decisions).
      - `src/protocol/methods.ts`: method-name constants and a typed `ClientRequestMap`/`ServerNotificationMap`.
      - `src/rpc/connection.ts`: a JSON-RPC 2.0 peer with request ids, pending map, timeouts, cancellation, `-32601`/`-32602`/`-32603` errors, and server-to-client requests.
      - `src/rpc/transports.ts`: `stdioTransport(stdin, stdout)` with newline framing that tolerates partial lines and splits large lines, and `memoryTransportPair()`.
      `pnpm-workspace.yaml` already globs `packages/*`. Do not run pnpm.
      Files: `cybercoder/packages/app-server/{package.json,tsconfig.json,src/protocol/types.ts,src/protocol/methods.ts,src/rpc/connection.ts,src/rpc/transports.ts,src/rpc/connection.test.ts}`.
      Verify: the tsx test run passes (request/response, a server request round-trip, unknown method → -32601, a partial-line frame, a timeout). The tsc typecheck is clean.

- [ ] B2. Config service: TOML subset, layering, and `[desktop]`.
      - `src/config/toml.ts`: a parser and serializer for tables, dotted keys, quoted keys (`[projects."C:\\x"]`), basic and literal strings, integers, floats, booleans, arrays, inline tables, and comments. Unsupported syntax (dates, multiline strings) throws with line numbers. Writes are minimal edits: `setValue(doc, keyPath, value)` keeps comments and the order of untouched lines.
      - `src/config/config.ts`: load user `config.toml` from `CYBERCODER_HOME`, the profile, project `.cybercoder/config.toml` when the project is trusted, and `-c` overrides; return the effective config plus `origins` (which layer set each key). It implements `config/read`, `config/value/write`, and `config/batchWrite` (writes go to the user layer; values are validated against a key schema for the keys in 0.5.3).
      - `src/config/home.ts`: home dir resolution and 0600 permissions for `auth.json`.
      Files: `cybercoder/packages/app-server/src/config/{toml.ts,config.ts,home.ts,toml.test.ts,config.test.ts}`.
      Verify: tsx tests pass, including a round-trip of a realistic config (profiles, mcp_servers, projects with Windows paths, `[desktop]`) and a comment-preserving write.

- [ ] B3. Rollout store and thread manager.
      - `src/store/rollout.ts`: append-only JSONL writer (0.5.3 line format; `session_meta` first; fsync on turn end), a reader that rebuilds `Thread`/`Turn`/`ThreadItem[]` and the model history, a list function that scans `sessions/` newest-first with a small index file `sessions/index.json` (rebuildable, so the rollout stays the source of truth), archive/unarchive by moving the file between `sessions/` and `archived_sessions/`, delete, rename (an `event_msg` of type `thread_name_updated`), and a `history.jsonl` prompt log.
      - `src/threads/threadManager.ts`: start/resume/fork (fork copies the rollout up to `lastTurnId`/`beforeTurnId`, with `forkedFromId`), read/list/loaded, status tracking, `thread/rollback`, and `thread/name/set`. Each emits the notifications in 0.5.2.
      Files: `cybercoder/packages/app-server/src/store/rollout.ts`, `src/threads/threadManager.ts`, `src/store/rollout.test.ts`, `src/threads/threadManager.test.ts`.
      Verify: tsx tests pass: start → two turns → resume rebuilds identical items; fork before turn 2; archive and list filters; a corrupt last line is ignored with a warning; a missing `session_meta` is rejected.

- [ ] B4. Model client: providers with a Responses-style stream.
      Extend `ChatChunk` in `cybercoder/packages/providers/src/types.ts` with `{type:'reasoning'; text}`, and extend `ProviderMessage.content` to allow image parts (`{type:'image', url}`), keeping string content valid. Add `cybercoder/packages/providers/src/codeva-responses.ts`, `CodevaResponsesProvider`: it calls `POST {base}/coder/responses` and `GET {base}/coder/models` with the token from a `getAccessToken()` callback, parses the 0.5.1 SSE events, and handles `Retry-After`, abort, and idle timeout (`stream_idle_timeout_ms`, default 300 000). Model it on `packages/codic-runtime/src/provider.ts`, which stays as it is for old builds. In app-server, `src/model/modelClient.ts` picks the provider from config: `codeva` → `CodevaResponsesProvider`; `wire_api='chat'` → the existing `packages/providers/src/openai.ts` (with `base_url`, `env_key`); `anthropic`/`ollama` → the existing classes. It applies `request_max_retries`/`stream_max_retries` with backoff and implements `model/list` (backend catalog, or `[model_providers]` entries with a static `models` list).
      Files: `cybercoder/packages/providers/src/{types.ts,codeva-responses.ts,codeva-responses.test.ts,index.ts}`, `cybercoder/packages/app-server/src/model/modelClient.ts`, `src/model/modelClient.test.ts`.
      Verify: `cd cybercoder/packages/providers; ..\cli\node_modules\.bin\tsx.CMD --test src/codeva-responses.test.ts src/anthropic.test.ts src/router.test.ts` passes, as do the app-server tests (fake fetch). The existing `packages/codic-runtime` tests still pass: `cd packages/codic-runtime; .\node_modules\.bin\tsx.CMD --test src/*.test.js`.

- [ ] B5. Turn engine, tools, and approvals (the agent loop).
      - `src/turn/promptBuilder.ts`: base instructions (our own text modelled on the structure in cli §3.1: persona, channels, autonomy, coding style, tool usage; written fresh and not copied verbatim from `_raw/prompt-input.txt`), a permissions block that describes the active sandbox/approval policy, AGENTS.md discovery (project root marker `.git` down to cwd, `AGENTS.override.md` then `AGENTS.md`, then fallback names, `project_doc_max_bytes` budget with a truncation note), an `<environment_context>` block (cwd, shell, date, timezone, writable roots, network), and a skills list (left empty until C3).
      - `src/turn/turnEngine.ts`: sample → stream deltas as `item/agentMessage/delta` and `item/reasoning/summaryTextDelta` → run tool calls in order (in parallel only when every call is read-only) → append outputs → sample again until no tool calls, interrupted, or failed. It supports `turn/steer` (queued input joins at the next sample boundary; errors `no_active_turn`/`expected_turn_mismatch`/`empty_input`), `turn/interrupt` (abort the provider and kill running commands; turn status `interrupted`), structural auto-compaction when estimated tokens exceed `model_auto_compact_token_limit` or 90% of `contextWindow` (use `/coder/compact` for codeva, otherwise reuse `manageContext` from `packages/core/src/context.ts`, emitting a `contextCompaction` item), tool-output truncation to 10 000 tokens (`trimToolOutput`), `thread/tokenUsage/updated`, and `turn/diff/updated` (unified diff of the files changed this turn, from snapshots taken before each write).
      - `src/tools/`:
        - `exec_command`/`write_stdin`: unified exec with schema from cli §3.2; `child_process.spawn` with the user's shell (PowerShell on Windows, `$SHELL -lc` elsewhere); sessions kept by `session_id` and returned when `yield_time_ms` passes; `max_output_tokens`; `tty:true` returns an error that PTY is not available in this build; background terminals are cleaned on thread unload.
        - `apply_patch`: freeform Codex envelope from cli §3.3 (`*** Begin Patch`, Add/Delete/Update File, `*** Move to:`, `@@` hunks, `*** End Patch`) with a strict parser, context matching that tolerates trailing whitespace, line-ending preservation, and an atomic write per file; produces a `fileChange` item.
        - `update_plan{plan:[{step,status}]}` → `turn/plan/updated` and a `plan` item.
        - `view_image{path}` → data URL attached to the next sample.
        - `web_search{query}` → backend `/coder/web-search` (codeva only), shown as a `webSearch` item.
        - `request_user_input` (plan mode only).
        - The read-only helpers `read_file`, `list_dir`, `grep` reuse `packages/tools/src/builtin/{read-file,list-dir,grep}.ts` through relative imports (third-party-free; check their imports first). They are kept because the weaker gateway models do better with them than with shell reads.
      - `src/approvals/policy.ts`: the 0.6 policy, a command splitter (`| && || ; ( ) $( )`) checked segment by segment against the safe list and `prefix_rule`s from `rules/*.rules` (parse `prefix_rule(pattern=[...], decision="allow")` lines only), `acceptForSession` caching per thread, and a server request → decision → `serverRequest/resolved` notification. `approval_policy=never` plus a denied action returns a sandbox-denied output to the model instead of asking.
      Files: `cybercoder/packages/app-server/src/turn/{promptBuilder.ts,turnEngine.ts}`, `src/tools/{execCommand.ts,applyPatch.ts,updatePlan.ts,viewImage.ts,webSearch.ts,readTools.ts,registry.ts}`, `src/approvals/policy.ts`, plus tests `src/tools/applyPatch.test.ts`, `src/tools/execCommand.test.ts`, `src/approvals/policy.test.ts`, `src/turn/turnEngine.test.ts` (with a scripted fake provider).
      Verify: tsx tests pass: a patch add/update/delete/move plus a malformed envelope; exec with a yield and `write_stdin` poll; a long command interrupted; policy cases (safe read in read-only, write outside roots denied, prefix rule allow, acceptForSession); a turn engine run of text → tool call → approval accept → patch → final message, with the expected notification order; steer mid-turn; interrupt.

- [ ] B6. App-server dispatcher and entry points.
      - `src/server.ts`: `createAppServer({home, transport, clientKind})` wires connection + config + threads + turn engine + account (`account/read` → backend `/coder/account` via `account/accessToken/read`, or the `auth.json` API key).
      - `src/bin/stdio.ts`: a stdio entry that writes logs to stderr as JSON only when `CYBERCODER_LOG` is set, and never writes tokens.
      - `src/index.ts`: exports.
      Every implemented method is wired. Codex methods we don't implement return -32601.
      Files: `cybercoder/packages/app-server/src/{server.ts,index.ts,bin/stdio.ts,server.test.ts}`.
      Verify: `server.test.ts` passes. It drives initialize → thread/start → turn/start against a fake provider over `memoryTransportPair` and asserts the response and notification sequence, plus `config/read`/`config/value/write`/`model/list`/`thread/list`.

- [ ] B7. Codic main: app-server host, settings store, IPC.
      - `src/main/appServerHost.ts`: spawn `process.execPath` with `ELECTRON_RUN_AS_NODE=1` and the bundled `dist/main/app-server.js`. In dev, the same file built by electron-vite. Env: `CYBERCODER_HOME` (default `~/.cybercoder`), `CODEVA_API_BASE_URL` from the main-process value. JSON-RPC over stdio using the B1 `connection.ts` (alias import). Restart with backoff `[100,250,500,1000,2500,5000]` ms and broadcast `codex-app-server-connection-changed`. Answer `account/accessToken/read` from the stored Supabase session (the existing token refresh in `index.ts`). Route approval requests and notifications to the window that owns the thread (the owner map is filled by `thread/start`/`thread/resume` calls from that window); unowned ones go to the focused main window.
      - `src/main/desktopSettings.ts`: the in-scope rows of the registry in screens §6 (the `appearance*`, `sansFontSize`, `codeFontSize`, `usePointerCursors`, `useFontSmoothing`, `reduced-motion-preference`, `git-*`, `worktree-*`, `confirm-before-close`, `followUpQueueMode`, `composerEnterBehavior`, `composerPlainTextMode`, `show-context-window-usage`, `autoArchiveAfterDays`, `open-link-in-target-preference`, `primary-number-shortcut-target`, `default-workspace-full-view`, `sidebar-show-projects-in-recents`, notification keys, `localeOverride`, terminal shell, `custom_file_handlers`) with `{key, storage, default, schema (hand-written validators), agentAccess}`. Storage kinds: `configuration` → `[desktop]` in `config.toml` through app-server `config/value/write`; `global-state` and `persisted-atom` → `app.getPath('userData')/codic-global-state.json` (debounced 500 ms, atomic rename). Unknown defaults marked "(unparsed)" in the docs get the Codex UI default stated in screens §5.1, or are left out.
      - IPC in `src/preload/index.ts` and `src/shared/contracts.ts`: `codic.appServer.request(method, params)` through a main-side **allowlist** of the 0.5.2 client methods (reject anything else), `codic.appServer.onMessage(cb)` for notifications and server requests, `codic.appServer.respond(id, result)` for approvals, and `codic.settings.get/set/subscribe`. Keep the existing `auth`, `app`, `workspace.choose*`, `terminal`, `companion`, and updater members. Remove the old `runtime`/`history`/`checkpoint`/`schedule run` members, including their handlers in `index.ts`. Rewire local schedules to call `thread/start` + `turn/start`.
      - `electron.vite.config.ts`: add the main input `app-server: ../../cybercoder/packages/app-server/src/bin/stdio.ts` (output `dist/main/app-server.js`) and the alias `@cybercoder/app-server`. Add the same path to `tsconfig.json`. Remove the `@cybermind/codic-runtime` alias once nothing imports it.
      Files: `codic/desktop/src/main/{appServerHost.ts,appServerHost.test.ts,desktopSettings.ts,desktopSettings.test.ts,index.ts}`, `src/preload/index.ts`, `src/shared/contracts.ts`, `electron.vite.config.ts`, `tsconfig.json`; delete `src/main/runtime-bridge.*`, `history.*`, `task-ownership.*`.
      Verify: `npm.cmd run typecheck` passes. `npx vitest run src/main` passes: the host test spawns `node` running a tiny fake JSON-RPC script, checks restart backoff, the allowlist rejection, and token-request answering; the settings tests cover defaults, validation, and storage routing. `npm.cmd run build` produces `dist/main/app-server.js`.

- [ ] B8. Renderer foundation: router, store, theme, layout shell.
      - `src/renderer/app/router.ts`: a hash router with the in-scope routes from screens §3: `/`, `/local/:threadId`, `/projects`, `/archive`, `/skills`, `/plugins` (MCP + skills management only), `/automations` (local schedules), `/settings/:slug`, `/settings/:slug/*`, `/first-run`, `/login`, `/select-workspace`. It keeps back/forward history and handles the `navigate-to-route` menu message.
      - `src/renderer/app/store/`: an `AppServerClient` wrapper over the preload bridge, a normalized store (threads, turns, items keyed by id, streaming delta merge, pending server requests, models, config, account, settings) built on `useSyncExternalStore`, and selectors.
      - `src/renderer/app/theme/`: CSS variables for light and dark; system mode follows `prefers-color-scheme` and the main `system-theme-variant-updated`; accent/background/foreground/contrast overrides from Appearance settings; UI and code font size variables.
      - `src/renderer/app/Shell.tsx`: a custom title bar region matching `titleBarOverlay`, sidebar, main column, and right workspace panel (Review/Terminal/Files tabs) with draggable splitters.
      - Responsive rules, implemented in `layout.ts` as a pure function that is unit-tested: width ≥ 1280 shows sidebar + thread + panel; 960–1279 auto-collapses the panel to an overlay; < 960 turns the sidebar into a slide-over drawer opened by a toggle (Ctrl+B also works); < 640 makes the composer toolbar wrap and the settings nav a top select. Set the window min size to 480×560 in `index.ts`.
      - Delete the old renderer files listed in 0.2. Update `main.tsx` and `index.html` (keep the CSP).
      Files: `codic/desktop/src/renderer/app/**`, `src/renderer/main.tsx`, `src/renderer/index.html`, `src/renderer/styles/base.css` (new, split per area: `base.css`, `sidebar.css`, `thread.css`, `composer.css`, `settings.css`, `review.css`).
      Verify: `npx vitest run src/renderer/app` passes (router parse/serialize, store delta merge, layout breakpoints). `npm.cmd run typecheck` passes.

- [ ] B9. Sidebar, home, thread view, and composer.
      - Sidebar (screens §4): New chat, Search (filters `thread/list` by `searchTerm`), Projects (from `local-store` projects plus the `cwd` of threads), Pinned, recent Chats grouped by project or flat (the `sidebar-show-projects-in-recents` setting), and a per-thread menu with Pin, Rename, Archive, Mark read/unread, Delete (with confirm), Open in Explorer, Copy working directory, and Fork. The per-project menu has Archive all and Remove project. Bottom links go to Settings, Skills, MCP, and Automations.
      - Home: project picker and composer.
      - Thread view: item renderers for every `ThreadItem` in 0.5.2:
        - markdown agent messages (in-house renderer `app/markdown.tsx`: headings, lists, code fences with copy, inline code, links opened through main `shell.openExternal` or the in-app setting; no raw HTML);
        - collapsible reasoning summary;
        - command execution with live output, exit code, and duration;
        - file change with inline diff (in-house `app/diff.ts` unified-diff parser + renderer, diff marker style setting);
        - plan checklist, web search, compaction marker, and MCP tool call.
        The view also has turn status/interrupted/failed banners, approval cards (command/file change, with Approve = Enter and Decline = Escape, Approve for session, and the reason shown), a find bar (Ctrl+F) and context usage meter (`thread/tokenUsage/updated`, shown when the setting is on), and copy/export as Markdown.
      - Composer:
        - multiline with `composerEnterBehavior`;
        - model picker from `model/list` (locked models disabled with the plan name), reasoning effort picker limited to `supportedReasoningEfforts` (labels Light/Medium/High/Extra High);
        - permissions menu (Default = workspace-write + on-request, Read only, Full access with confirm dialog, Custom → Settings › Configuration), plan-mode toggle (collaboration mode `plan`);
        - attachments: files/folders through the existing `contextFiles.ts`, images as `localImage`;
        - `@` file mention with `fuzzyFileSearch/*`, `$skill` mention;
        - slash commands that map to real actions: `/new /fork /compact /model /reasoning /plan /rename /archive /delete /status /mcp /skills /init /review /diff /feedback`; others are not listed;
        - follow-up while running per `followUpQueueMode` (steer → `turn/steer`, queue → a local queue sent at `turn/completed`, interrupt → `turn/interrupt` then send);
        - a Stop button.
      Files: `codic/desktop/src/renderer/app/{sidebar,home,thread,composer}/**`, `app/markdown.tsx`, `app/diff.ts`, tests `app/markdown.test.tsx`, `app/diff.test.ts`, `app/thread/items.test.tsx`, `app/composer/composer.test.tsx`.
      Verify: `npx vitest run src/renderer/app` passes. Covered cases: each item type renders from fixture JSON; approval keyboard handling calls `respond` with `accept`/`decline`; slash command parsing; enter behavior variants; locked model disabled.

- [ ] B10. Workspace panels: Review, Terminal, Files.
      - Review panel: unified/split diff of the last turn (`turn/diff/updated`) and of the git working tree (`command/exec` running `git diff --no-color` and `git status --porcelain=v1` in the thread cwd), with per-file collapse, line comments kept locally (reuse the `ReviewComment` contract), and "Send comments to agent" as `turn/start` text.
      - Terminal: move the xterm/node-pty code from `TerminalPanel.tsx` into `app/panels/TerminalPanel.tsx`, with multiple tabs rooted at the thread cwd and the shell from the General setting.
      - Files: a tree from `fs/readDirectory` with open-in-editor (`open-in-target-preferences`).
      Files: `codic/desktop/src/renderer/app/panels/**`, delete `src/renderer/TerminalPanel.tsx` and `DiffReviewPanel.tsx`.
      Verify: vitest panel tests (diff split view from fixture, comments to prompt text) pass, and typecheck passes.

- [ ] B11. Settings, every in-scope page from screens §5/§5.1, each backed by real storage.
      Nav groups: App (General, Appearance, Notifications, Configuration, Personalization, Keyboard shortcuts), Integrations (MCP servers, Skills), Coding (Hooks, Model Providers, Git, Worktrees, Environments), Data (Archived chats, Device storage), Account (Account, Usage), Debug. "Back to app" button; collapsible nav; search box.
      - General: language (en only + Auto, stored in `localeOverride`), default open destination, terminal shell, link destination, launch at login (`app.setLoginItemSettings`), update when idle, confirm before closing, prevent sleep while running (`powerSaveBlocker`), auto-archive days, full view by default, follow-up behavior, Enter behavior, plain text composer, context usage, and import from `.cyber`/Claude (AGENTS.md/CLAUDE.md copy only).
      - Appearance: color mode, separate light/dark, accent/background/foreground/contrast, translucent sidebar (Windows: ignore if not supported, with a note), UI/code fonts and sizes (14/12 defaults), code theme (2 built-in themes per mode), diff markers, reduce motion, pointer cursors, reset.
      - Notifications: turn completion (Off / When unfocused / Always) and permission requests, through Electron `Notification`, plus sound on/off.
      - Configuration: scope selector (User / Project `config.toml`), approval policy, sandbox, network access (workspace-write only), web search (disabled/live), verbosity, reasoning summary, show full access in composer, "Open config.toml" (shell.openPath), and a raw custom settings editor (validated by `config/batchWrite`). Values set by a non-user layer show their origin.
      - Personalization: custom instructions (`developer_instructions` in config) and an editor for the user-level `AGENTS.md` (`~/.cybercoder/AGENTS.md`).
      - Keyboard shortcuts: searchable list from the command registry, rebinding with conflict detection, reset all. Defaults from screens §7: New chat Ctrl+N, Search Ctrl+K, Toggle sidebar Ctrl+B, Toggle diff panel Ctrl+Alt+B, Settings Ctrl+,, Find Ctrl+F, Focus composer, Shortcuts sheet Ctrl+/, chats 1–9.
      - MCP servers: list from `mcpServerStatus/list` plus an add/edit form (STDIO/Streamable HTTP fields from §5.1) written with `config/batchWrite` under `mcp_servers.<id>`, enable toggle, and reload. The status call returns -32601 until C2; the page then shows the configured servers from `config/read` with status "unknown", which is real data.
      - Skills: list/toggle through `skills/list`/`skills/config/write`, with the same fallback until C3 (list `~/.cybercoder/skills` via `fs/readDirectory`).
      - Hooks: list from `hooks/list` (empty state until C).
      - Model Providers: list `modelProvider/list`, add/edit `[model_providers.<id>]` (name, base_url, env_key name only, never the key value, wire_api), set default, Test connection (one `model/list` call against that provider), delete.
      - Git: branch prefix, force push, draft PRs, merge method, commit/PR instructions, worktree root.
      - Worktrees: keep count, auto cleanup, and a list of git worktrees from `git worktree list --porcelain` with delete (confirm).
      - Environments: per-project setup script stored in `<project>/.codex/environments/environment.toml`; read the Codex layout note in screens §5.1 and use `.cybercoder/environments` instead.
      - Archived chats: `thread/list{archived:true}` with unarchive/delete.
      - Device storage: sizes of sessions/archived/logs and "delete archived older than N days".
      - Account: email, plan, sign out.
      - Usage: limits from `account/rateLimits/read`.
      - Debug: app-server status, restart, open logs folder, copy diagnostics (redacted), and the existing performance trace.
      Files: `codic/desktop/src/renderer/app/settings/**`, `app/commands/registry.ts` (command ids, default keybindings, menu wiring), `src/main/index.ts` (menu items → `navigate-to-route`/command messages, global shortcut handling), tests `app/settings/settings.test.tsx`, `app/commands/registry.test.ts`.
      Verify: vitest passes. Tests cover each page rendering with fixture config and calling the right bridge method on change, keybinding conflict detection, and the configuration origin badge.

- [ ] B12. Onboarding, sign-in screen, command palette, and final integration.
      - Port the existing sign-in gate UI (auth handoff flow in `index.ts` unchanged) to the new shell.
      - First-run: pick a workspace and choose the default permission mode.
      - Command palette (Ctrl+Shift+P) over the command registry, and a shortcuts sheet.
      - Update `README.md` "Current preview boundary" and `docs/agent-runtime.md` to describe the app-server architecture and the real boundaries (0.3, 0.6).
      Files: `codic/desktop/src/renderer/app/{onboarding,palette}/**`, `codic/desktop/README.md`, `codic/desktop/docs/agent-runtime.md`.
      Verify: `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build` all pass. Then a manual smoke: `npm.cmd run dev` (with network to the backend), sign in, open a project, send "list the files here", approve the command, see output and the final message, run a second turn that edits a file through `apply_patch`, see the diff in Review, restart the app, and confirm the thread resumes from the sidebar. Record the result in the loop findings. If sign-in or the network is unavailable, use a `[model_providers]` entry with `wire_api="chat"` pointing at any configured OpenAI-compatible provider, and say so.

Acceptance checks for B:
1. The app-server tsx tests and typecheck are green. Codic `typecheck`, `test`, and `build` are green.
2. No renderer file imports `cybercoder` runtime code directly. The renderer only talks to the app-server through the preload allowlist.
3. Every settings control in B11 persists (verified by tests) and changes behavior where one is defined (theme, font size, Enter behavior, follow-up mode, approval policy, sandbox).
4. Resizing from 1600 px down to 480 px wide never produces horizontal scrolling in the main shell (layout tests plus a manual check).
5. No placeholder or "coming soon" UI for the 0.3 items.

## C. Cybercoder CLI (`cybercoder/packages/cli`, plus app-server extensions)

Commands: `cd cybercoder/packages/cli; .\node_modules\.bin\tsx.CMD --test <files>`, `.\node_modules\.bin\tsc.CMD -p tsconfig.json --noEmit`, and `.\node_modules\.bin\tsup.CMD` (build). App-server commands as in B. The cli `tsconfig.json` has `rootDir: ./src`. Importing `../../app-server/src/...` breaks that, so change it to `rootDir: "../.."` (as `codic-runtime` does) and add `paths` for `@cybercoder/app-server`. Add the same alias in `tsup.config.ts`.

- [ ] C1. Sandbox and exec hardening in the app-server.
      - `exec_command` `tty:true` through a PTY when `@homebridge/node-pty-prebuilt-multiarch` is resolvable at runtime: a dynamic import inside a try/catch; Codic provides it; the CLI does not have it installed, so it falls back to the honest error.
      - Execution environment: `CYBERCODER_SANDBOX=1`, the network-disabled flag, and an env allowlist (`shell_environment_policy`: inherit all/core/none, exclude patterns default `*KEY*`, `*TOKEN*`, `*SECRET*`).
      - Persist `acceptWithExecpolicyAmendment` to `rules/default.rules`.
      - `thread/backgroundTerminals/list|clean`.
      - Linux: if `bwrap` is on PATH and the sandbox mode is read-only or workspace-write, wrap commands (`--ro-bind / / --bind <root> <root> --unshare-net` when network is off). macOS: `sandbox-exec` with a generated profile. Windows stays policy-only. Every branch is reported by `sandbox/status`, which is a cybercoder method.
      Files: `cybercoder/packages/app-server/src/tools/execCommand.ts`, `src/sandbox/{envPolicy.ts,wrappers.ts,wrappers.test.ts}`, `src/approvals/policy.ts`.
      Verify: app-server tsx tests pass (env policy strips `*_KEY`; the wrapper builds the right argv per platform, unit-tested with a fake platform).

- [ ] C2. MCP client in the app-server.
      Reuse `packages/tools/src/mcp-client.ts` (read it: stdio JSON-RPC MCP client) and extend it with Streamable HTTP (`url`, bearer from `bearer_token_env_var`, `http_headers`). Load servers from `[mcp_servers.*]` and, for compatibility, from `.cyber/mcp.json` (`readMcpConfig`). Respect `enabled`, `startup_timeout_sec`, `tool_timeout_sec`, and `enabled_tools`/`disabled_tools`. Expose tools to the model as `mcp__<server>__<tool>` plus `list_mcp_resources`, `list_mcp_resource_templates`, and `read_mcp_resource`; produce `mcpToolCall` items; approval per server/tool is `approve` by default and `auto` when configured. Implement `mcpServerStatus/list`, `config/mcpServer/reload`, `mcpServer/tool/call`, and `mcpServer/startupStatus/updated`. An MCP failure never breaks the thread.
      Files: `cybercoder/packages/app-server/src/mcp/{manager.ts,httpTransport.ts,manager.test.ts}`, `packages/tools/src/mcp-client.ts` (only if a needed export is missing).
      Verify: tsx tests pass with a fake stdio MCP server script (`node` child) and a fake HTTP server (`node:http`): list tools, call, timeout, disabled tool hidden.

- [ ] C3. Skills, hooks, review, and memories of the project doc.
      - Skills: discover `SKILL.md` (frontmatter `name`, `description`) in `$CYBERCODER_HOME/skills`, `<repo>/.agents/skills`, `<repo>/.cybercoder/skills`, and the bundled `packages/cli/skills-bundled` (scope `system`). Inject the skills list into the prompt as in cli §3.1 / §8 (roots table plus one line per skill), with progressive disclosure (the model reads the `SKILL.md` itself). `$name` mentions and `UserInput.skill` add the skill file content to that turn. Implement `skills/list`, `skills/config/write` (`[skills.<name>] enabled`), and `skills/changed`.
      - Hooks: `[hooks]` config with events `sessionStart, sessionEnd, userPromptSubmit, preToolUse, postToolUse, stop`, command handlers only (JSON on stdin, exit code 2 = block with stderr shown to the model). Trust is required: hooks run only in trusted projects or from the user config. Implement `hooks/list`. Read `packages/cli/src/runtime/hooks.ts` for reuse.
      - Review: `review/start{threadId, target: uncommittedChanges | baseBranch{branch} | commit{sha} | custom{instructions}}` runs a review turn with a review prompt over the git diff and emits `enteredReviewMode`/`exitedReviewMode` items with the findings.
      Files: `cybercoder/packages/app-server/src/{skills/skills.ts,hooks/hooks.ts,review/review.ts}` plus tests for each.
      Verify: tsx tests pass (skill discovery and scope order, disabled skill hidden, hook blocks a tool, review target builds the right git command).

- [ ] C4. CLI entry and non-interactive commands (cli-commands-and-flags).
      Replace `packages/cli/src/index.tsx` with a commander-based `src/main.ts` (tsup entry updated; `bin/cybermind.mjs` keeps the three bin names working) that runs the app-server in-process through `memoryTransportPair`.
      Commands:
      - `cybercoder [PROMPT]`: TUI, from C5.
      - `exec [PROMPT|-]` with `--json` (JSONL events from cli §10: `thread.started`, `turn.started`, `item.started|updated|completed`, `turn.completed{usage}`, `turn.failed`, `error`, with item types `agent_message`, `reasoning`, `command_execution`, `file_change`, `mcp_tool_call`, `web_search`, `todo_list`, `error`), `-o/--output-last-message FILE`, `--output-schema FILE` (sent as instructions plus validation of the final JSON, failing the turn if invalid), `--ephemeral`, `--skip-git-repo-check`, `--color`, `-i/--image`, `exec resume [--last|ID] [PROMPT]`. In exec, approvals default to `never`; a denied action is reported to the model.
      - `resume [--last|--all|ID]`, `fork [ID]`.
      - `login` (API key prompt or `--with-api-key` from stdin, stored in `auth.json`), `login status`, `logout`.
      - `mcp list|get|add|remove` (edits `[mcp_servers]` via the TOML writer).
      - `app-server` (stdio, B6 entry).
      - `sandbox -- <cmd>` (runs a command under the C1 policy and wrappers).
      - `features list`, `debug models`, `doctor` (home, config parse, backend reachability via `/coder/health`, auth state, sandbox mode, MCP status).
      - `completion <shell>` (bash/zsh/fish/powershell from the commander tree).
      Global flags: `-m/--model`, `-p/--profile`, `-c key=value`, `-s/--sandbox`, `-a/--ask-for-approval`, `--full-auto` (workspace-write + on-request), `--dangerously-bypass-approvals-and-sandbox`, `-C/--cd`, `--add-dir`, `--oss` (provider `ollama`), `--search`.
      Remove the legacy command modules that have no Codex counterpart from the registry and delete them: `consensus`, `collaboration`, `color`, `custom-server`, `ecosystem`, `rich-io`, `secret`, `stubs`, `workflow`, `automation`, `advanced`, and their tests. Keep `rpc-server.ts`/`rpc-entry.ts`: read `packages/vscode-extension/src/cli-bridge.ts` and keep its protocol working, or point it at `app-server` if that is a drop-in.
      Files: `cybercoder/packages/cli/src/main.ts` (new), `src/exec/{execCommand.ts,jsonEvents.ts,jsonEvents.test.ts}`, `src/commands/*` (rewritten per command), `tsup.config.ts`, `tsconfig.json`, `package.json` (`test` script list updated to the new test files), `bin/cybermind.mjs`.
      Verify: cli tsx tests pass (JSONL mapping from a recorded notification sequence; `-c` parsing; mcp add/remove edits). `tsc --noEmit` is clean. `tsup` builds `dist/main.js`. `node dist/main.js --help` lists the commands. `node dist/main.js exec --json "say hi"` against a fake provider (env `CYBERCODER_FAKE_PROVIDER=1`, test-only and documented) prints valid JSONL.

- [ ] C5. TUI (ink 5 + react 18, both installed).
      Rewrite `src/app.tsx` and the components:
      - transcript of items, with the same item kinds as B9 rendered for a terminal: markdown to ANSI (in-house), diff coloring, collapsible command output;
      - composer: multiline, history from `history.jsonl` with up/down, `@` file mention popup through `fuzzyFileSearch`, `$` skill popup, `!cmd` → `thread/shellCommand`, Esc to interrupt, Enter while running → steer or queue per `[tui] follow_up`;
      - approval overlay: y = accept, a = accept for session, n = decline, Esc = cancel, with the command and reason shown;
      - status line: model, effort, sandbox/approval, context %, and cwd;
      - resume picker, model picker (efforts), and a permissions picker.
      Slash commands (cli §11) that map to implemented features: `/model /permissions /new /resume /fork /rename /archive /delete /compact /review /diff /status /mcp /skills /hooks /init /mention /ps /stop /usage /logout /quit /exit /cd /pwd /export /experimental /feedback` (feedback writes a local redacted bundle path). Each has a description and usage, and unknown commands show an error.
      Keep the existing `ModelPicker.test.ts` behavior where it still applies, or replace the test.
      Files: `cybercoder/packages/cli/src/{app.tsx,tui/**}`, `src/components/*` (rewritten or deleted), tests `src/tui/slash.test.ts`, `src/tui/markdownAnsi.test.ts`, `src/tui/composer.test.ts`.
      Verify: cli tsx tests pass, typecheck is clean, and tsup builds. Manual: `node dist/main.js` in a scratch folder shows the TUI; `/status` shows the sandbox line; a turn with an approval works end to end through the backend or a `[model_providers]` entry.

- [ ] C6. Integration and docs.
      - Rebuild Codic against the extended app-server: `npm.cmd run build` in `codic/desktop`; the MCP, Skills, and Hooks settings pages now show live data.
      - Update `cybercoder/README.md` (commands, config keys, sandbox honesty note) and `packages/cli/README.md` if present. Add a `CHANGELOG.md` entry.
      - Keep `packages/codic-runtime` and its tests building, because installed Codic builds don't use it but its tests are part of the monorepo.
      Files: `cybercoder/README.md`, `cybercoder/CHANGELOG.md`.
      Verify: all package test commands listed in A, B, and C pass. Codic `typecheck`, `test`, and `build` pass.

Acceptance checks for C:
1. `exec --json` emits only the event and item types in cli §10, and a golden test pins them.
2. `resume --last` continues a thread created by `exec`, and `fork` creates a new thread whose history ends at the chosen turn.
3. The MCP stdio and HTTP fake-server tests pass. A configured server's tools appear as `mcp__server__tool`.
4. Every slash command listed in C5 performs its action. No command prints "not implemented".
5. `doctor` reports the real sandbox mode (policy, bwrap, or seatbelt).

## Provider/model test matrix step (after C)

Run `cd backend; npm.cmd run provider-matrix -- --direct`. If a backend runs locally and `CODER_TEST_TOKEN` is set, also run `--http http://localhost:<PORT>/api/v1`. Then run `cybercoder exec --json` once per working model, with `-m <slug>` and a prompt that needs one `exec_command` call. Record the results in `.agents/tasks/codex-clone/provider-matrix.json` and `.md`, marking each model as working with tools, text only, or failing (with a redacted reason). Remove models that are confirmed dead from the `codic.routes.js`/catalog lists only with evidence from two runs.

## Risks

1. **Offline package registry.** No new dependencies can be installed, so TOML, markdown, diff, and the router are written in-house. Bugs there affect config writes, so these modules need the strongest tests. If the network comes back, switching to `smol-toml` is allowed but not required.
2. **Test runners blocked by the sandbox** (`EPERM lstat D:\`, the backend suite running past 400 s). Coders may be unable to run tests in a restricted sandbox. They must report this rather than claim green. Backend hangs are likely `mongodb-memory-server` trying to download a binary offline, or open Mongo/Redis handles; run route tests individually.
3. **Scope for one session per loop.** B is the largest (app-server core plus a full renderer rewrite). If time runs short, the order inside B is B1–B7 (working app and agent), then B8–B10, then B11/B12. Unfinished pages must be omitted from the nav, not stubbed. The fix pass must list what was omitted.
4. **Free gateway models are weak at tool calling.** Many routes in `MODEL_MAP` are not tool-capable (`TOOL_CAPABLE_PROVIDERS`). The agent experience depends on `supportsTools` routing; the catalog must flag non-tool models, and Codic/CLI must warn when one is chosen for an agent turn.
5. **`stream_options` incompatibility** with some OpenAI-compatible proxies. Mitigated by the single retry in A2. Watch for providers that ignore it silently (usage then stays estimated, which is labelled).
6. **Windows has no OS sandbox.** Policy-only enforcement is weaker than Codex. It is mitigated by approvals and stated in the UI. This must not be described as isolation.
7. **Codic token handoff to the child process.** The `account/accessToken/read` server request keeps tokens out of env and argv. A bug could leak them into logs. Reviewers check every log call in `appServerHost.ts` and the app-server.
8. **Backward compatibility:** installed Codic 0.1.x uses `/api/v1/codic/turns`. A1 must keep it byte-compatible, and `codic.routes.test.js` guards this.
9. **Deleting legacy CLI commands** may break `packages/vscode-extension` if it shells out to them. Read `vscode-extension/src/cli-bridge.ts` before deleting, and keep `rpc-server.ts`.
10. **Unknowns from RE** (desktop-unknowns, cli-unknowns): pixel layout, exact rollout field layout, and some slash spellings were inferred. We match names and behavior, not pixels. Where a Codex detail is unknown, the plan uses the simplest behavior that keeps existing features working.
11. **Mixed build systems:** Codic bundles cybercoder sources through aliases, so a TypeScript error in `packages/app-server` breaks the Codic build. Run the app-server typecheck before every Codic build.

## Digest

- `backend/src/routes/codic.routes.js`: module-level `modelCatalog`, `getModelCatalog()`, `modelAliases`, `resolveModel()`, `codicTurnLimiter` (rateLimit + `CodicRateLimitStore`), `turnSchema`, and `router.post('/turns', ...)` with `flushToolCalls` and the `tool_calls_delta` merge, `usage` handling, and SSE `emitEvent`. Covered by `src/routes/codic.routes.test.js` (mocks `../middleware/auth.js` → `requireAuth`, `../models/UsageAnalytics.js`, devices, handoffs, gateway).
- `backend/src/services/llm/gateway.js`: `llmGateway.complete({messages, model, temperature, plan, effort, tools, tool_choice, max_tokens, routePolicy, response_format, signal})` yields `info`, `token`, `tool_calls_delta`, `finish`, `done`, `error`, `route`. Streaming `chat.completions.create` calls are at ~746 (brahma), ~861 (primary), ~921 (OpenRouter fallback), and ~1024 (provider failover). Also `completeNonStream`, `TOOL_CAPABLE_PROVIDERS`, and `buildToolParams`. No usage chunk today (stated in `codic.routes.js`).
- `backend/src/server.js`: route mounts at lines 205–243. Add `app.use('/api/v1/coder', coderRoutes)` after line 241.
- `backend/src/middleware/auth.js`: `requireAuth` accepts a Supabase JWT or an API key (sets `viaApiKey`). It has user-owned uncommitted changes: do not edit.
- `backend/package.json`: `"test": "node --experimental-test-module-mocks --test src/**/*.test.js"`, ESM, Node ≥ 22. The deps include `openai`, `zod` 4, `express-rate-limit`, and `supertest`.
- `cybercoder/packages/codic-runtime/src/provider.ts`: `CodevaProvider` (`/codic/models`, `/codic/turns` SSE parser). It is the pattern for `codeva-responses.ts`. Tests are in `provider.test.js` and `runtime.test.js`. `runtime.ts` exports `isSafeReadOnlyCommand` and `constrainReadOnlyToolPaths`.
- `cybercoder/packages/providers/src/types.ts`: `ChatChunk` (`text`, `tool_call`, `usage`, `done`), `ProviderMessage{role, content:string, toolCalls?, toolCallId?}`, `ChatRequest`, and `LLMProvider`.
- `cybercoder/packages/core/src/{agent-loop.ts,context.ts}`: `runAgentLoop`, `AgentEvent`, `manageContext`, `trimToolOutput`, and `windowForModel`. Reuse the context helpers.
- `cybercoder/packages/tools/src/{mcp-client.ts,mcp-config.ts,approval.ts,builtin/*}`: `loadMcpTools`, `gateMcpTools`, `readMcpConfig` (`.cyber/mcp.json`), `ApprovalGate`, and the read/list/grep tools.
- `cybercoder/packages/cli/{package.json,tsconfig.json,tsup.config.ts}`: bins `cm`/`codeva`/`cybercoder` → `bin/cybermind.mjs`; tsup entry `src/index.tsx` with `@cybermind/*` aliases; `rootDir ./src`; installed binaries are tsx, tsup, tsc, and esbuild. Deps: ink 5, react 18, and commander 12.
- `cybercoder/package.json`: scripts use `corepack pnpm` (pnpm 8.15.0, which cannot be downloaded offline).
- `codic/desktop/package.json`: scripts `typecheck`, `test` (vitest run), and `build` (`electron-vite build && tsc --noEmit`). Electron 45, React 19, xterm 6, and node-pty (homebridge).
- `codic/desktop/electron.vite.config.ts`: main aliases to the cybercoder sources, preload output `index.cjs`, renderer root `src/renderer`, and the CSP transform.
- `codic/desktop/src/main/runtime-bridge.ts`: `CodicRuntimeBridge` (one primary run, approvals, checkpoints), which B7 replaces. `src/preload/index.ts` exposes `CodicBridge` (`companion`, `app`, `workspace`, `history`, ...) over the `codic:*` IPC channels. `src/main/local-store.ts` uses `node:sqlite` `DatabaseSync` (schema v4).
- What was verified during planning:
  - Every subproject has its `node_modules`.
  - `npm.cmd view` hung, so there is no registry access. `corepack pnpm test` failed with `ENOTFOUND registry.npmjs.org`.
  - `vitest`/`tsx` in this sandbox failed with `EPERM lstat 'D:\'`.
  - `backend npm.cmd test` ran past 400 s, and `codic.routes.test.js` alone ran past 120 s.
  - No test was observed passing in the planner's sandbox. Coders must establish the baseline first by running each subproject's tests before editing.
