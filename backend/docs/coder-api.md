# Coder API (`/api/v1/coder`)

Model gateway for Codic desktop and the cybercoder CLI. The backend samples models only; tools always run on the client (the cybercoder app-server). Source: `src/routes/coder.routes.js`.

## Common rules

- Auth: `Authorization: Bearer <token>`. The token is a Supabase session JWT (Codic) or a Codeva API key (CLI). `/health` needs no auth.
- Every response sets `Cache-Control: no-store`. The CORS policy accepts requests with no `Origin` header (Electron main process, CLI).
- Errors use `{"error":{"code","message"}}`. Messages never contain provider names, keys, or key counts.
- Pre-stream HTTP errors: `400 INVALID_REQUEST`, `401`, `403 MODEL_LOCKED`, `429 RATE_LIMITED` (hourly plan limit, with `Retry-After`), `429 QUOTA_EXCEEDED` (monthly tokens, with `quota`), `502 PROVIDER_UNAVAILABLE` (non-streaming endpoints).
- `/responses`, `/compact`, `/spec` and `/text` share the hourly per-user limiter `coder-turns` (plan `requestsPerHour`).

```sh
BASE=https://cybercli-api.onrender.com/api/v1
TOKEN=...   # never paste a real token into shared logs
```

## GET /health

```sh
curl -s $BASE/coder/health
# {"ok":true,"version":"1.0.0"}
```

## GET /models

`{models: ModelInfo[], defaultModel}`. `defaultModel` is `auto` unless `CODER_DEFAULT_MODEL` names an unlocked model.

```
ModelInfo = {
  slug, displayName, description, tier, locked,
  contextWindow, maxOutputTokens,
  supportsTools, supportsParallelToolCalls,
  supportedReasoningEfforts: ('none'|'minimal'|'low'|'medium'|'high'|'xhigh')[],
  defaultReasoningEffort, supportsReasoningSummaries,
  inputModalities: ('text'|'image')[],
  visibility: 'list'|'hide'
}
```

```sh
curl -s -H "Authorization: Bearer $TOKEN" $BASE/coder/models
```

## GET /account

```json
{"user":{"id":"…","email":"…","plan":"pro","viaApiKey":false},
 "limits":{"requestsPerHour":500,"monthlyTokens":{"limit":500000,"used":1200,"remaining":498800,"resetsAt":"…"}}}
```

`email` is omitted for API-key callers. Backs the app-server's `account/read` and `account/rateLimits/read`.

## GET /providers

```json
{"providers":[{"id":"groq","displayName":"Groq","configured":true,"status":"ok","lastCheckedAt":null}]}
```

`status` is `ok`, `degraded`, `down`, or `unknown`, derived from in-process key-pool success and failure counters. No key data or counts are returned. `lastCheckedAt` is `null` because the backend does not run active health checks.

## POST /responses (SSE)

Request (strict; unknown fields are rejected):

```json
{ "model": "auto", "instructions": "string <= 64000",
  "input": [
    {"type":"message","role":"user|assistant|developer|system","content":"text or [{type:'input_text',text}|{type:'input_image',image_url}]"},
    {"type":"function_call","call_id":"c1","name":"read_file","arguments":"{\"path\":\"README.md\"}"},
    {"type":"function_call_output","call_id":"c1","output":"…"},
    {"type":"reasoning","summary":[{"type":"summary_text","text":"…"}]} ],
  "tools": [{"type":"function","name":"read_file","description":"…","parameters":{}}],
  "tool_choice": "auto|none|required", "parallel_tool_calls": true,
  "reasoning": {"effort":"low","summary":"auto|concise|detailed|none"},
  "text": {"verbosity":"low|medium|high"}, "max_output_tokens": 8192,
  "temperature": 0.4, "prompt_cache_key": "thread id" }
```

Limits: 240 000 characters of conversation, 64 tools, 96 000 characters of tool schema, 8 images. `reasoning` items are accepted and dropped from the upstream request. `developer`/`system` messages become system messages. `reasoning.effort` is forwarded as `reasoning_effort` only to OpenAI reasoning models (`o*`, `gpt-5*`). `parallel_tool_calls`, `text.verbosity`, `reasoning.summary`, and `prompt_cache_key` are accepted for Codex compatibility and have no upstream effect yet.

Events are `data: <json>\n\n` lines. `: ping` comments arrive every `CODER_SSE_HEARTBEAT_MS` (default 15 s).

| type | fields |
|---|---|
| `response.created` | `response:{id, model, provider_family:'codeva'}` |
| `response.output_text.delta` | `item_id, delta` |
| `response.reasoning_summary_text.delta` | `item_id, delta` (only when the upstream streams reasoning) |
| `response.output_item.done` | `item:{type:'message', id, role:'assistant', content:[{type:'output_text', text}]}` or `item:{type:'function_call', id, call_id, name, arguments}` |
| `response.completed` | `response:{id, status:'completed'|'incomplete', incomplete_details?:{reason:'max_output_tokens'}, usage:{input_tokens, output_tokens, reasoning_output_tokens?, cached_input_tokens?, estimated}}` |
| `response.failed` | `response:{id, status:'failed'}, error:{code, message}` |

Stream error codes: `INVALID_TOOL_CALL` (a tool not in the request), `INVALID_TOOL_ARGUMENTS` (truncated or non-object JSON), `PROVIDER_UNAVAILABLE`, `UPSTREAM_INCOMPLETE` (the provider stream ended without completing), `TURN_FAILED`. A stream ends with exactly one `response.completed` or `response.failed`. `usage.estimated` is `true` when the provider sent no usage and the figures are a 4-characters-per-token estimate. Usage counts against the monthly quota. Closing the connection aborts the upstream request.

```sh
curl -N -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"model":"auto","input":[{"type":"message","role":"user","content":"Reply with OK"}]}' \
  $BASE/coder/responses
```

## POST /compact

Summarizes a history for context compaction. Not streamed.

```sh
curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"model":"auto","input":[{"type":"message","role":"user","content":"…"}]}' \
  $BASE/coder/compact
# {"summary":"…","usage":{"input_tokens":120,"output_tokens":80,"estimated":true}}
```

`instructions` (<= 16 000 characters) is appended to the fixed summarization instruction.

## POST /web-search

```sh
curl -s -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"query":"node test runner mock.module","maxResults":5}' $BASE/coder/web-search
# {"results":[{"title":"…","url":"https://…","snippet":"…"}]}
```

`maxResults` is 1–10 (default 5). Uses `src/utils/webSearch.js` (DuckDuckGo, then Wikipedia).

## POST /spec

The editor sends a feature or bugfix request and optional steering text to the authenticated model gateway.
Both text fields have a limit of 12,000 characters. The API returns a draft for review. Only the editor can write it into the project.

```json
{"kind":"feature","prompt":"Let teams export reports","steering":"Follow the existing export service conventions."}
```

The result contains two Markdown strings named `requirements` and `design` with up to 16,000 characters each, and a `tasks` array of 1 to 32 unique single-line titles of up to 300 characters. Invalid model output produces HTTP 502. The API stores usage totals without persisting the submitted prompt or draft.

## Shared account and writing

`GET /usage?days=7` groups daily and model totals over the same UTC window of 1 to 90 days. The response includes the inclusive last UTC date in `through`. The default `scope=account` includes all tracked products and historical usage. Use `scope=codic` for calls recorded through the Codic and coder endpoints since source tracking began. These rows contribute once to the shared account quota. The account balance renews on the first UTC day of the next month. Switching plans keeps the current period’s spend.

The website dashboard at `/codic/account` uses these endpoints, the same account profile as Codic desktop, and the signed-in device list. Only profiles explicitly made public appear at `/codic/u/:username`. Their public endpoint exposes name, username and photo only.

`POST /api/v1/writing/check` accepts text up to 6,000 UTF-16 code units, an optional range, writing goals and dictionary terms. The older `/api/v1/completions/grammar` path shares the same provider, rate limit and credit policy. Only the older path uses a per-account, per-plan result cache.

`POST /api/v1/completions/rewrite` accepts the same text and goals plus one mode from `formal`, `casual`, `shorter`, `longer`, `confident`, `simplify`, `diplomatic`, `direct`, `empathetic` and `proofread`. Successful checks and rewrites consume at least one credit. Writing rows in usage report credit-equivalent tokens.

## Local verification

Run `npm run build` to load the native Node API and check health, access control and CORS on loopback. Run `npm test` for the mocked suites. Run `npm run test:codic-stack` for a temporary MongoDB integration test with mocked Supabase and language models. The MongoDB test runner accepts a local binary through `MONGOMS_SYSTEM_BINARY`.

Configure `CHROME_EXTENSION_IDS` in production with the comma-separated IDs of approved extensions. An empty setting accepts syntactically valid unpacked extension IDs during development.

To create the backend deployment ZIP and its SHA-256 checksum under `backend/dist/`, run `npm run package:zip` from the source checkout with Python 3.10 or later available as `python`. Run `npm run verify:zip` to compare the archive against the current runtime sources and verify its contents. The package uses sorted paths, LF endings and fixed timestamps. It contains [installation instructions](install-backend.md) as `README.md`.

Run `npm run verify:zip -- --smoke` to extract a temporary copy, install production dependencies using the lockfile, check the dependency tree and run the API health and authentication checks. Set `npm_config_offline=true` to require a populated npm cache.

## Provider matrix

`npm run provider-matrix -- --help`. `--direct` probes every configured provider/model route; `--http <baseUrl>` probes this API with `CODER_TEST_TOKEN`. Results go to `.agents/tasks/codex-clone/provider-matrix.json` with errors redacted.

## Legacy

`/api/v1/codic/turns` and `/api/v1/codic/models` keep their wire format for installed Codic 0.1.x builds.

### Registered devices

`GET /api/v1/codic/devices` requires authentication. The `devices` array contains the current user's 50 most recently seen active devices, newest first. Each item includes only `device_id`, `platform`, `display_name`, `app_version` and `last_seen_at`. Revocation removes a device from the list. A new registration for the same account and device ID makes it active again.

### Local image attachments

For `POST /api/v1/codic/turns`, a user message accepts a string or an array of 1–64 text and image parts. Use the following shape with a complete base64 payload.

```json
{"messages":[{"role":"user","content":[{"type":"text","text":"Explain this layout."},{"type":"image_url","image_url":{"url":"data:image/png;base64,…"}}]}]}
```

The entire request accepts at most three images of up to 2 MiB each, across all user messages. The server checks canonical base64 and file signatures for PNG, JPEG and WebP. It rejects remote links as image parts. All message text and tool-call history still share the 240,000-character limit. Express caps the JSON body at 10 MiB. Select a configured model that supports image input. The server forwards the inline image to the chosen model and never fetches a user-provided image URL.

## Optional direct provider reports

Codic 0.2.2 supports authenticated account requests to `/api/v1/codic/direct-usage`. Client-reported counts never enter the credit ledger. Reports use receipt time in UTC and expire after 90 days through a MongoDB TTL index.

- POST accepts only eventId (UUID), provider (instance ID), model (model ID), inputTokens and outputTokens. A repeat event ID for the same user returns accepted=false without changing totals. The limit is 240 submissions per account per minute.
- GET accepts days of 1, 7, 30 or 90. It returns scope=direct with totals, daily, byModel and providerDays. A report above 5,000 model/provider/day combinations returns HTTP 422.
- DELETE clears the current account's direct reports across all periods. It leaves future desktop consent settings unchanged.

Enable **Sync usage to Codeva** in a provider's configuration. This requests streaming usage from the endpoint. Leave it disabled on services without stream_options support. Offline, interrupted and unreported calls can leave gaps. Provider invoices remain authoritative.
