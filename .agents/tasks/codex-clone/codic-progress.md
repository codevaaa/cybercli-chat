# codic / app-server progress (section B)

Shell is blocked in every run ("A sandboxed session could not be started because a prior session left an unconfirmed cleanup"). All work so far used file tools only. ui-gate.json does not exist, so there are no UI review findings. The gate is not APPROVED.

## Done in earlier runs
- B1 complete: `cybercoder/packages/app-server` RPC, transports, protocol types and method table.

## Done in run 3 (this run), all under `codic/desktop`
Additive approach: the original workbench (`src/renderer/App.tsx`, `runtime-bridge`) is untouched and still mounted. New code sits beside it.

Shared (pure, unit-tested):
- `src/shared/commands.ts`: 100+ command registry from screens section 7, default keybindings, normalizer, conflict detection, override sanitizer, key-event to accelerator, `MENU_OWNED_COMMANDS`.
- `src/shared/desktopSettings.ts`: registry of the in-scope desktop settings (about 75 keys) with Codex defaults, validators, storage kind, agent access, `sanitizeSettings`, `assertValidSetting`.
- `src/shared/layout.ts`: responsive rules (wide >= 1280, medium 960-1279, narrow 640-959, compact < 640), `MIN_WINDOW` 480x560.
- `src/shared/slashCommands.ts`: slash command table that maps to real actions, parser and menu matcher.
- `src/shared/appServerAllowlist.ts`: client-method allowlist for the renderer.

Main process:
- `src/main/desktopSettingsStore.ts`: validated, debounced, atomic JSON persistence in `userData/codic-settings.json`, change subscriptions, corrupt-file recovery.
- `src/main/appServerHost.ts`: spawns the app-server (ELECTRON_RUN_AS_NODE), JSON-RPC over stdio, allowlist enforcement, restart backoff `[100,250,500,1000,2500,5000]`, answers `account/accessToken/read` from main, routes approvals to the renderer.
- `src/main/appMenu.ts`: application menu from the registry, tray (open, new chat, search, settings, quit), `dispatchCommand`.
- `src/main/desktopIntegration.ts`: wires settings IPC (`codic:settings-*`), app-server IPC (`codic:appserver-*`), command IPC, shell-open of known locations, power-save blocker, login item, turn/permission notifications honouring the notification settings, close-to-tray support.
- `src/main/index.ts`: calls `setupDesktopIntegration` in `whenReady`, min window size 480x560, close-to-tray hook, dispose on quit.
- `src/shared/contracts.ts` + `src/preload/index.ts`: new `settings`, `appServer`, `commands`, `shell` bridge members.
- `electron.vite.config.ts`: adds the `app-server` main entry only when `cybercoder/packages/app-server/src/bin/stdio.ts` exists.

Renderer (`src/renderer/app/`):
- `AppRoot.tsx` (mounted from `main.tsx`): hash router, theme application, command handling, command palette (Ctrl+Shift+P), settings overlay above the still-mounted workbench.
- `router.ts`, `theme.ts`, `settingsClient.ts`, `appServerClient.ts`, `CommandPalette.tsx`, `app.css` (responsive, reduced motion, pointer cursors, diff marker style).
- Settings: `settings/pages.ts` (declarative pages), `FieldControls.tsx`, `SettingsPage.tsx` (nav groups, search, back button, collapsible nav, select nav below 640 px), `KeyboardShortcutsPage.tsx` (search, rebinding, conflicts, reset), `SpecialPages.tsx`.
- Tests written (not run): `src/shared/shared-modules.test.ts`, `src/main/appServerHost.test.ts`, `src/main/desktopSettingsStore.test.ts`, `src/renderer/app/app-modules.test.ts`.

## Done in run 4 (app-server, so the settings pages have a real backend)
Under `cybercoder/packages/app-server/src`, Node built-ins only:
- `config/toml.ts` + `toml.test.ts`: TOML subset parser/serializer, comment-preserving `setValue`, CRLF kept, line-numbered errors.
- `config/config.ts` + `config.test.ts`: home resolution, user/project(trusted)/cli layering with origins, validated `write`/`batchWrite` (atomic, refuses to edit an unparsable file, rejects secrets like `api_key` in provider/MCP entries), `writeSecretFile` (0600).
- `store/rolloutIndex.ts`: reads rollout heads (`session_meta` first line required; corrupt lines skipped), list with cwd/search/archived/cursor, archive/unarchive by move, delete, rename via `thread_name_updated` event.
- `server.ts` + `server.test.ts`: `createAppServer` dispatcher. Implemented: `initialize`, `config/read|value/write|batchWrite`, `model/list` (backend `/coder/models`), `modelProvider/list`, `permissionProfile/list`, `collaborationMode/list`, `experimentalFeature/list`, `account/read`, `account/rateLimits/read`, `account/logout`, `thread/list|archive|unarchive|delete|name/set`, `skills/list`, `skills/config/write`, `hooks/list`, `mcpServerStatus/list` (configured servers, status `notStarted`/`disabled`), `config/mcpServer/reload`, `fs/readDirectory`, `fs/readFile` (2 MB cap), `command/exec` (argv, no shell, bounded output, timeout). The access token is requested from the client through `account/accessToken/read`, falling back to `auth.json`; it is never logged.
- Turn engine methods (`thread/start`, `turn/*`, `review/start`, ...) return -32601 "not supported by cybercoder in this build". No fake success.
- `bin/stdio.ts`: stdio entry. With it present, `electron.vite.config.ts` now bundles `dist/main/app-server.js` and Codic main starts it.
- `index.ts`: exports.

## Checklist: settings pages
Done and persisted (file store): General, Appearance (with reset), Notifications, Git, Worktrees cleanup fields, Environments scripts (stored per project), Keyboard shortcuts.
Done but depend on the app-server (show its real error while it is missing): Configuration, Personalization, MCP servers, Skills, Hooks, Model Providers, Archived chats, Device storage, Account, Usage, Worktree list.
Done, local only: Debug, About.
Not done: Plugins marketplace page, per-project config scope selector on Configuration, import-from-other-agent, mirroring `configuration`-kind settings into `config.toml [desktop]` (needs B2 config service).

## Checklist: screens
Done: settings overlay, command palette, keyboard shortcut rebinding, application menu, tray, theme/font/pointer/motion application, responsive settings layout.
Not done (the original workbench still provides its own versions, wired to the old runtime): home/new thread, sidebar, thread view and item renderers, composer (model/effort/permissions menus, slash menu UI, `@` mentions), approval cards, find bar, review/diff panel, terminal panel move, file tree panel, automations screen, skills/plugins screens, onboarding/first-run port, auto light/dark for the old workbench.

## Known gaps and risks
- The app-server now has config, rollout listing and the dispatcher (run 4). Still missing: the rollout writer, model client (B4), turn engine, tools and approvals (B5). So no new chat can run through the app-server yet. The original workbench still runs chats through the old runtime.
- Menu items for commands the original workbench does not handle (new chat, archive, ...) dispatch a `codic-command` window event that nothing listens to yet. Only `settings`, `showKeyboardShortcuts` and `commandPalette` register accelerators on the menu so the workbench keeps its own key handling. The window is frameless, so the menu is mostly visible on macOS.
- The theme variables (`--cx-*`) style the new screens only. The original workbench keeps its own theme.
- Old files listed in plan 0.2 for deletion were not deleted, because the replacement screens do not exist.

## Unverified (shell blocked)
Nothing below was run.
- `npm.cmd run typecheck` in `codic/desktop`. Possible issues: type inference in `def(...)` calls in `desktopSettings.ts`, JSX typing in the new TSX files.
- `npx vitest run` in `codic/desktop` for the four new test files. The host test spawns `node -e` with an inline fake server.
- `npm.cmd run build` (electron-vite) in `codic/desktop`.
- `tsx --test src/**/*.test.ts` and `tsc --noEmit` in `cybercoder/packages/app-server`, now covering `connection.test.ts`, `config/toml.test.ts`, `config/config.test.ts`, `server.test.ts`. Risk: `server.test.ts` uses the global `Response`/`fetch` types (Node 18+), and `tsconfig` must include `@types/node`.
- electron-vite bundling of `app-server.js` (two-entry main build) is unverified.
