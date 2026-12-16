# Core gate review (plan section B)

Verdict: CHANGES_REQUESTED

Evidence: the coder's record (`codic-progress.md`) says only B1 is done: `cybercoder/packages/app-server` has package.json, tsconfig, `rpc/connection.ts`, `rpc/transports.ts`, a test file, and `protocol/{types,methods}.ts`. It lists B2 to B9 (config, rollout, model client, turn engine, dispatcher, Codic main/preload/IPC, renderer) as "Not done". `codic/desktop/package.json` still describes the old app (`main: ./dist/main/index.js`, same dependency set). I found no app-server dispatcher or Codic IPC code for the section B work.

Blockers:
1. The app-server has no config, rollout, model client, turn engine or request dispatcher (B2 to B5, B7). The RPC protocol therefore cannot serve any method, such as thread/turn start. The requested Codex-equivalent core does not exist.
2. The Electron main process does not spawn or connect to the app-server. There is no preload bridge or IPC channel set for it (B6 to B8), so the Codic GUI cannot reach the core. Add main-process app-server lifecycle management, a typed contextBridge preload API, and IPC handlers with sender validation.
3. The progress file contradicts itself: it says core-gate.json is CHANGES_REQUESTED and also that none exists. This is a record problem only.

Unrun checks are not counted as blockers. The rejection is for missing required functionality.
