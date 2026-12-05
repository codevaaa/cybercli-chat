# Backend progress (plan section A)

No `backend-review.json` existed, so this pass implements section A from scratch. Nothing was committed.

## Changes

| Step | Files | What |
|---|---|---|
| A1 | `src/services/coder/turnCore.js` (new), `src/routes/codic.routes.js`, `src/services/coder/turnCore.test.js` (new) | Catalog, aliases, `resolveCoderModel`, `createTurnLimiter(prefix, message)`, `checkQuota`, `estimateTokens`, `ToolCallAccumulator` moved out of the Codic router. Codic's wire format and error order are unchanged. |
| A2 | `src/services/llm/gateway.js`, `src/services/llm/gatewayStream.test.js` (new) | `createChatStream` (adds `stream_options.include_usage`, retries once without it on a 400 that names it), `streamMetaEvents` (`usage` and `reasoning` chunks), `reasoningEffortParams` (OpenAI `o*`/`gpt-5*` only). All four streaming call sites use them. New chunk types and `stream_options` are only active when the caller passes `wantMeta: true`; only `/api/v1/coder/responses` does, so existing consumers (chat, completions, cli, agent, ide, v1, council, swarm, dossier) receive exactly the same requests and chunks as before. Also exports `listModelRoutes()` and `getProviderClient()` for the matrix script. |
| A3 | `src/services/coder/catalog.js`, `catalog.test.js` (new) | `buildModelCatalog(plan)` returns full `ModelInfo[]` and `defaultModel` (`auto`, or `CODER_DEFAULT_MODEL` when unlocked). |
| A4 | `src/services/coder/responses.js`, `responses.test.js` (new) | `inputToChatMessages`, `toolsToChatTools`, `streamResponse` mapping gateway chunks to the 0.5.1 SSE events. |
| A5 | `src/routes/coder.routes.js`, `coder.routes.test.js` (new), `src/server.js` | `/api/v1/coder`: health, models, account, providers, responses (SSE, `: ping` heartbeat), compact, web-search. Mounted after `/api/v1/codic`. CORS already accepts requests without `Origin`; unchanged. |
| A6 | `scripts/provider-matrix.js`, `scripts/provider-matrix.test.js` (new), `package.json` | `--direct` (default) and `--http <baseUrl>` modes, `--only`, `--probes`, `--concurrency` (default 4), `--timeout` (default 20 s), `--dry-run`, `--help`. Errors are redacted (SecretScanner, bearer tokens, `sk-`, long opaque strings, env secret values). Script `provider-matrix` added. |
| A7 | `docs/coder-api.md` (new), `.env.example` | Contract with curl examples; `CODER_DEFAULT_MODEL`, `CODER_SSE_HEARTBEAT_MS`, `CODER_TEST_TOKEN` documented without values. |

## Verification

**Not run.** The shell was retried after the parent's two "continue" messages, including after a restart. Every `execute_pwsh` call still failed before starting with: "A sandboxed session could not be started because a prior session left an unconfirmed cleanup". No command ran: no test, no `node src/server.js`, no `provider-matrix --help` or `--dry-run`. The tests are written, but whether they pass is unknown.

Static review done in place of running anything:
- Mocks resolve to the files the code imports. `turnCore.js` imports `../CodicRateLimitStore.js`, the same file the codic and coder route tests mock.
- The coder route test's gateway mock exports `TOOL_CAPABLE_PROVIDERS`, which `catalog.js` needs. Its `keyPool` mock covers `hasKeys` and `getPoolStats`, the only keyPool functions used in that import chain.
- `codic.routes.js` has no remaining references to removed names (`modelAliases`, `toolChars`, `quotaLimit`, `hasKeys`, `messageTextLength`). Its 429 limiter message is the same object as before.
- `plans.js`, `browserProviders.js`, and `apinex.js` have no imports, so the unmocked imports in the new tests pull in no database or network modules.

## Continuation pass

Shell retried once at the start of this pass and was still blocked with the same "unconfirmed cleanup" error. `backend-gate.json` does not exist, so there are no gate findings to fix. No code changes were made in this pass. All checks below stay unverified.

## Unverified (shell blocked)

1. `node --experimental-test-module-mocks --test src/services/coder/turnCore.test.js src/services/coder/catalog.test.js src/services/coder/responses.test.js` (A1, A3, A4)
2. `node --experimental-test-module-mocks --test src/services/llm/gatewayStream.test.js src/routes/codic.routes.test.js src/routes/completions.extension.test.js src/routes/agent.routes.test.js src/services/llm/*.test.js` (A2, plus the check that existing consumers are unchanged)
3. `node --experimental-test-module-mocks --test src/routes/coder.routes.test.js` (A5)
4. `node --test scripts/provider-matrix.test.js`. This file is outside the `src/**` glob that `npm test` uses, so it has to be run explicitly. (A6)
5. `node scripts/provider-matrix.js --help` and `node scripts/provider-matrix.js --direct --only groq --dry-run` (A6)
6. `npm.cmd test`, the full suite (A7)
7. `node src/server.js`, then `curl http://localhost:<PORT>/api/v1/coder/health`, which should return `{ok:true}` (acceptance check 2)
8. Reviewer grep: confirm that the new code never logs `getKey(` results or `process.env` values (acceptance check 4)

Commands to run once the shell works (from `backend/`):

```
node --experimental-test-module-mocks --test src/routes/coder.routes.test.js src/routes/codic.routes.test.js src/services/coder/turnCore.test.js src/services/coder/catalog.test.js src/services/coder/responses.test.js src/services/llm/gatewayStream.test.js scripts/provider-matrix.test.js
node --experimental-test-module-mocks --test src/routes/completions.extension.test.js src/routes/agent.routes.test.js src/services/llm/*.test.js
node scripts/provider-matrix.js --help
node scripts/provider-matrix.js --direct --only groq --dry-run
npm.cmd test
```
