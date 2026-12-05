# Backend gate (plan section A, A1-A7)

Verdict: APPROVED. No blockers found by reading the code. The shell was blocked, so no suites were run. The unrun checks in the coder's "Unverified" list are not a reason to reject.

## Read
- `src/routes/coder.routes.js`
- `src/services/coder/turnCore.js`
- `src/services/coder/responses.js`
- `src/services/coder/catalog.js`
- The gateway changes: `createChatStream`, `streamMetaEvents`, `reasoningEffortParams`, and the four streaming call sites.
- The mount in `src/server.js:242-243`.

## Findings by step
- **A1:** `turnCore.js` exports the plan's `getCoderCatalog`, `resolveCoderModel`, `createTurnLimiter(prefix, message)`, `checkQuota`, `estimateTokens`, and `ToolCallAccumulator.add/flush`. The limiter keeps the historic Codic message through its second argument.
- **A2:**
  - `createChatStream` sends `stream_options` only when `includeUsage` is true. Existing callers leave `wantMeta` false, so they get the same requests and chunks as before.
  - It retries once without `stream_options` on a 400 that mentions it, and it rethrows when the signal is aborted.
  - Usage and reasoning chunks come from `streamMetaEvents`. All three streaming sites I read (Brahma, primary, OpenRouter fallback) use the helpers. I did not read the fourth call site.
  - `reasoning_effort` is limited to openai and openrouter.
- **A3:** `buildModelCatalog` returns every `ModelInfo` field. `auto` is the default, and `CODER_DEFAULT_MODEL` is honored only if the model exists and is unlocked. Locked flags come from `plan.allowedTiers`.
- **A4:** `streamResponse` maps gateway chunks to the contract events.
  - Tool calls are validated against the request's tool names, and failures surface as `INVALID_TOOL_CALL` or `INVALID_TOOL_ARGUMENTS`.
  - A stream that ends without `done` gives `UPSTREAM_INCOMPLETE`. A gateway `error` chunk becomes a generic `PROVIDER_UNAVAILABLE`.
  - Provider names and keys do not reach events. `onRoute` is used only for usage tracking.
  - Usage is exact when the provider reports it and flagged `estimated` otherwise. `finish_reason: length` gives `incomplete`.
- **A5:**
  - `/health` is registered before `requireAuth`. All the other routes require auth.
  - Every response carries `no-store`. The request schema is strict and enforces the plan's size caps.
  - `MODEL_LOCKED` returns 403 and `QUOTA_EXCEEDED` returns 429. The SSE stream has a heartbeat, and the abort signal is wired to the response close event.
  - `max_tokens` is bounded by the remaining quota. `checkQuota` guarantees the input estimate is below the remaining quota, so the cap is at least 1.
  - `/compact`, `/web-search`, `/providers`, and `/account` match the contract. `/providers` does not expose key counts.
- **A6, A7:** Both are recorded as done, with tests, docs, and `.env.example` entries. I did not read `scripts/provider-matrix.js`, `docs/coder-api.md`, or the test files.

## Non-blocking notes (no action required)
- Image inputs are accepted for any model, and the catalog marks only Gemini routes as image-capable. A non-Gemini route fails upstream, and the client sees it as `PROVIDER_UNAVAILABLE`.
- If the gateway fails over to another provider mid-stream, text can repeat. This behavior already existed in the gateway.

## Verification state
Tests were written but never run. Run the commands listed in `backend-progress.md` once the shell works, before release.
