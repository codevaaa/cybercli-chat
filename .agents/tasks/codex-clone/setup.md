# Setup report

## Directories
- Created: `.agents/tasks/codex-clone/`, `docs/codex-re/`, `D:/gptulternative/scratch/codex-app` (empty, outside repo).

## Access (read-only, direct reads work; no copies made)
- Codex Desktop `OpenAI.Codex_26.1123.13983.0_x64__2p2nqsd0c76g0`: listing and file reads OK.
  - `app/resources`: app.asar (25 MB, readable), webview.asar (375 MB), app.asar.unpacked (8 files, 11 MB), native (7 files, 6 MB), plugins (314 files, 17 MB), skills (30 files), cua_node (2161 files, 233 MB), tectonic, plugin-signatures, default_app, accessibility, artifact-template-picker.
  - Binaries: codex.exe (395 MB), codex-code-mode-host.exe, codex-command-runner.exe, codex-windows-sandbox-service.exe, codex-windows-sandbox-setup.exe, rg.exe.
- Runtime `OpenAI.CodexPrimaryRuntime.v26-1204-27-0_...`: readable. Contains runtime.json, AppxManifest.xml, `plugins/openai-primary-runtime`, dependencies. Bundles node 24.22.3-cua.1, pnpm 11.25.0, python 3.12.16.
- CLI `@openai/codex` 0.170.0 in %APPDATA%/npm/node_modules: readable (bin, node_modules, package.json, README).

## Old releases
- `codic/desktop` has no `release*` folders. Contents: assets, build, dist, docs, node_modules, scripts, src, .env, .env.example, config files. (`.env` was not read.)

## Git
- Branch `codex/codic-preview-foundation`, HEAD 3b718273c52774b7a2b956e9834332ece8ae59e5.
- Pre-existing changes: ` M backend/src/middleware/auth.js`, `?? backend/src/middleware/auth.api-key.test.js`.

## Tool versions
- node v24.21.0; npm 11.19.0 (via `npm.cmd`; `npm.ps1` is blocked by PowerShell execution policy); pnpm not on PATH.
