# Codic 0.0.3 candidate

## Enable Auto on Render

Use the API service's private environment. Add a provider key as GROQ_API_KEY1 and set GROQ_MODEL to the exact accessible model ID. Use GROQ_TIER=free only if the account may serve this route to free users. Set GROQ_AUTOMATIC=true, LLM_TOOL_CANARY_ROUTES=groq/default and LLM_PAID_FALLBACKS=false. Review any older GROQ_API_KEY and numbered keys in the pool before enabling. A probe checks a single selected key each time. Each additional automatic route needs its own entry in the comma-separated canary list to require this check.

From backend, run `node --env-file=.env.codic.activation.local scripts/verify-codic-route.mjs` against an isolated environment containing one candidate. The command uses two bounded provider requests. Check for outcome ok and both Auto flags. The API withholds listed routes until a matching reply and a structured dummy tool call pass at startup. Each process repeats the check every six hours. A failure withholds the route until a passing check. Redeploy after correcting credentials. Check GET /api/v1/status/models and the operator session route /api/v1/status/keys for eligibility and recent checks. Verify a chat with tools from a signed-in desktop.

GROQ_VOICE_API_KEY enables Whisper in Voice Chat. Use GROQ_STT_MODEL=whisper-large-v3-turbo or whisper-large-v3. Prefer separate voice credentials for quota isolation. Audio is sent to Groq when selected. Ten-second clips produce incremental text, with a shorter final clip. Stopping playback or cancelling does not reverse work already received by a provider.

## Metrics

MongoDB stores UTC hourly completed and failed attempts, summed successful response times and reported usage in model_history. A TTL index expires buckets after 30 days. Writes are best effort and drop under database failure or over 64 concurrent writes. Public GET /api/v1/status/models/history?range=24h or 7d includes only currently configured public models. The current hour is partial. Cache time is one minute.

The admin session route GET /api/v1/status/costs?range=7d also includes private routes, token counts, priced and unpriced counts and estimated USD. Use LLM_PRICING_USD_PER_MILLION with JSON mapping provider/model to a two-number array of input and output USD per million tokens. Verify rates against your contract. Totals exclude attempts without reported counts or pricing. Cached token discounts, separate reasoning charges, media, probes and voice are outside this estimate. Reconcile invoices separately.

## Desktop checks

- In the browser guide, select up to three other tabs from the current profile. Review visible excerpts before sharing them. Check quotes against numbered excerpts. Follow links explicitly.
- In Plugins, add an HTTPS MCP endpoint, optionally supply a bearer token, enable the server and discover tools. Review each JSON argument object and native consent prompt. Disable or remove a server when finished. After interruption check remote state before retrying.
- In the project picker, select source files and review suggested imports and consumers. Scans are local and bounded. Parallel review helpers operate read-only. One writer may hold an overlapping workspace within an engine. Verify checkpoint file lists before restoring.
- Local diagnostic recording keeps 360 minute samples. GPU figures refer to system resources used by the graphics process. For extended validation, run the Codic Desktop workflow manually with extended_windows_test enabled. For an eight-hour run on a dedicated Windows VM use `node scripts/codic-stability.mjs --eight-hours` from the repository root with an unpacked QA build and MongoDB fixture available.
- The protected codic-signing environment needs CODIC_WINDOWS_PUBLISHER and CODIC_WINDOWS_CERT_SHA256 variables, CODIC_WINDOWS_PFX_BASE64 and CODIC_WINDOWS_PFX_PASSWORD secrets. Apple needs CODIC_MAC_TEAM_ID plus CODIC_MAC_P12_BASE64, CODIC_MAC_P12_PASSWORD, CODIC_MAC_API_KEY_BASE64, CODIC_MAC_API_KEY_ID and CODIC_MAC_API_ISSUER secrets. Run the two signed candidate workflows on main. Inspect publisher, timestamp, updater metadata, Team ID, package version, stapling and Gatekeeper results before promotion. Unsigned QA artifacts are excluded from stable automatic updates.
