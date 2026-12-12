# Codeva backend for Codic

Extract the entire ZIP to an empty directory. Keep `backend/` and `shared/` side by side. This release contains the Node.js API, the exact npm dependency lock, a native startup check and the shared editor release metadata. It excludes environment files, local data, credentials, installed packages, tests, development checkout shortcuts, model training files and the separate hunt engine and its commands.

## Install and verify

Use Node.js 24 and npm 11. The build was verified on Node.js 24.21.0. The first install requires access to the npm registry or a populated npm cache. In the extraction directory, run these commands.

```sh
cd backend
npm ci --omit=dev
npm run build
```

The build check loads the native API, listens on a temporary loopback port and checks health, authentication and origin handling. Run it before supplying any production configuration. It needs no database, accounts or model calls. The ZIP does not contain an installed dependency tree.

## Configure and start

Supply these settings through the host environment or its secret manager. Keep service credentials on the server.

| Setting | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT` | Set the environment to `production`. The default port is 3000. |
| `MONGODB_URI` | Use a durable MongoDB instance for application records, billing usage and device state. The local JSON fallback is for development only. |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_KEY` | Configure the existing Supabase project used for sign-in and account plans. |
| `ENCRYPTION_KEY` | Supply a stable 32-byte key in hex format. |
| `CODEVA_CODIC_HANDOFF_KEY` | Supply a separate stable 32-byte key in padded base64 for desktop sign-in handoffs. |
| `FRONTEND_URL`, `CHROME_EXTENSION_IDS` | Set a comma-separated list of additional trusted web origins and approved extension IDs respectively. An empty extension list accepts every syntactically valid ID. |
| `GEMINI_API_KEY` | Enables Gemini speech transcription and Gemini model requests. Configure other provider keys to match the selected catalog entries. |
| `DOSSIER_WORKER_ENABLED` | Set to `false` for a Codic-only deployment without the optional Studio worker. |

Run `npm start` from `backend/`. The server listens on all interfaces. Use the host's HTTPS proxy for public access. Check `GET /health` on the configured port and confirm database connectivity separately. Health alone does not verify third-party services. Use an existing project account for authenticated checks.

The ZIP does not provision Supabase, databases, payment or mail services, editor installer binaries or the optional Studio sandbox. Studio features need additional Python, Playwright Chromium and Docker setup. The included Dockerfile expects the extraction directory as build context.

## Verify the files

Compare the ZIP's SHA-256 with the checksum supplied alongside it. On Windows use `Get-FileHash -Algorithm SHA256` with the path to the ZIP. The internal `SHA256SUMS` lists each runtime file. On systems with GNU coreutils, run `sha256sum -c SHA256SUMS` from the extracted root before starting the service.
