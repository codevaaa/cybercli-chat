# Codex Desktop 26.1123: unknowns and how to close them

Ordered by impact on a codic clone.

1. **User data layout (blocked).** `C:/Users/pc/.codex`, `C:/Users/pc/AppData/Roaming/codex` and `.../Roaming/Codex` returned "Access is denied" from this sandbox, so the actual `[desktop]` table in config.toml, the global-state file location and contents, the sqlite schemas in use, and session/rollout files were not inspected. Close: rerun with access, list names only and redact values (never read `auth.json` contents).
2. **ChatGPT Desktop package (blocked).** `C:/Program Files/WindowsApps/OpenAI.ChatGPT-Desktop_1.2026.190.0_x64__2p2nqsd0c76g0` was access-denied. Its relation to the Codex package (shared shell or separate app) is unknown.
3. **Visual layout and responsiveness.** No CSS breakpoints, container queries, panel widths, minimum window size (`minWidth` comes from a variable) or component hierarchy were extracted. Close: scan `webview/assets/**/*.css` for `@media`/`@container` (the first attempt timed out), or observe the running app with the Electron/CDP runtime tools.
4. **Desktop SQLite column definitions.** Table names are known; `CREATE TABLE` bodies were not dumped. Close: extract the full SQL strings from `sqlite-writer.js`.
5. **Payload shapes of app-server messages.** Method names are complete for what the UI calls, but desktop-only fields (thread sections, queue, goal, attachments, timeline, readState) have no schema here. Close: locate the zod schemas in `app-server-host.js` or the `app-server-types` package chunk; or capture traffic from the running app.
6. **Merged settings defaults.** Defaults for `worktree-auto-cleanup-enabled`, `worktree-keep-count`, `reduced-motion-preference`, `mac-menu-bar-enabled`, `selected-avatar-id`, and the constant `nQ.sT` (upstream refresh mode) were not recovered; the default service tier key name is minified (`rQ`).
7. **Slash command spellings and behavior.** Names inferred from i18n id prefixes; the command table that maps `/name` to actions was not located.
8. **Gate-dependent visibility.** Which settings slugs and features appear for a given account depends on Statsig gates whose names per slug were not mapped.
9. **Sandbox flow ordering.** Windows sandbox setup/service/runner interplay is reconstructed from strings; the exact IPC between app-server, service and runner (pipe names, request schema) is unknown. Close: disassemble or trace process creation at runtime.
10. **Second privileged URL scheme** (`p.cSM`, service-worker enabled) name is minified; likely the `codex-sandbox` scheme but unverified.
11. **Plugin signature verification** (`res/plugin-signatures/`) was not traced.
12. **Main-process menu and tray.** Application menu layout and tray menu items were not extracted (titles exist in the command registry `menuTitle`).
13. **Locale catalogs** for non-English languages were not decoded beyond key lists; only English defaults are used.
14. **REA tooling.** The REA MCP server was not available, so no Evidence IDs exist; findings cite file paths and byte offsets instead.
