# Coder API (`/api/v1/coder`)

Model gateway for Codic desktop and the cybercoder CLI. The backend samples models only; tools always run on the client (the cybercoder app-server). Source: `src/routes/coder.routes.js`.

## Common rules

- Auth: `Authorization: Bearer <token>`. The token is a Supabase session JWT (Codic) or a Codeva API key (CLI). `/health` needs no auth.
- Every response sets `Cache-Control: no-store`. The CORS policy accepts requests with no `Origin` header (Electron main process, CLI).
- Errors use `{"error":{"code","message"}}`. Messages never contain provider names, keys, or key counts.
- Pre-stream HTTP errors: `400 INVALID_REQUEST`, `401`, `403 MODEL_LOCKED`, `429 RATE_LIMITED` (hourly plan limit, with `Retry-After`), `429 QUOTA_EXCEEDED` (monthly tokens, with `quota`), `502 PROVIDER_UNAVAILABLE` (non-streaming endpoints).
- `/responses` and `/compact` share the hourly per-user limiter `coder-turns` (plan `requestsPerHour`).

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

## Provider matrix

`npm run provider-matrix -- --help`. `--direct` probes every configured provider/model route; `--http <baseUrl>` probes this API with `CODER_TEST_TOKEN`. Results go to `.agents/tasks/codex-clone/provider-matrix.json` with errors redacted.

## Legacy

`/api/v1/codic/turns` and `/api/v1/codic/models` keep their wire format for installed Codic 0.1.x builds.
