# Codex Desktop 26.1123 (Windows MSIX): screens, routes, panels, settings

Source: static analysis of `app.asar` (SHA-256 `3242972E…AED9`) and `webview.asar` (SHA-256 `5609FFC3…C578`) from `C:/Program Files/WindowsApps/OpenAI.Codex_26.1123.13983.0_x64__2p2nqsd0c76g0/app/resources`, extracted to `D:/gptulternative/scratch/codex-re/{app,webview}` (not in the repo). Nothing was executed. Every row below comes from shipped code or message catalogs; layout, pixel sizes and visual behavior were not observed and are marked unknown.

Legend: **[O]** observed in shipped code/data, **[I]** inferred from observed code, **[D]** design choice for codic (not a Codex fact).

Working files in scratch (regenerable): `messages.tsv` (60,611 react-intl id → English default message → chunk file), `desktop_settings.tsv`, `commands.tsv`, `appserver_methods.txt`, `web_methods.txt`, `web_routes*.txt`, `main_types.txt`, `ipc_main.txt`.

## 1. Product shape [O]

- The MSIX package is branded **ChatGPT** (`AppxManifest.xml` DisplayName "ChatGPT", entry `app/ChatGPT.exe`) and the internal product is `openai-codex-electron` v26.1123.101703, build 33106, flavor `prod` (`app/package.json`). `Codex.exe` (20 KB) is a launcher stub.
- The runtime is "Owl", a Chromium 158.0.8127.89 shell that hosts Electron-compatible JS (`owl-electron-app.json`, `158.0.8127.89.manifest`, `owl-app.ini` with `UserDataDirectoryName=Codex`).
- One renderer bundle serves ChatGPT chat, "Work", and "Codex" modes. Mode switch commands: `switchToMode1` Chat (Ctrl+1/Alt+1), `switchToMode2` Work, `switchToMode3` Codex (`webview/.../async/992878.a005cf454b.js`).
- The webview is a React app using react-intl. The renderer entry is `webview/index.html` (CSP-locked, `#root` with `.startup-loader`), plus `detached-window.html` for secondary windows. 67 locale catalogs ship in `assets/locales/*.json.codex-gzip` (gzip JSON; English defaults are inlined in chunks).

## 2. Window types [O]

Window appearance kinds in main (`early-bootstrap-916-*.js`, function building BrowserWindow options): `primary`, `detached`, `browserCommentPopup`, `dictationSetup`, `globalDictation`, `screenOverlay`, `spotlight`, `avatarOverlay` (the floating "Mini"/pet). On win32/linux the primary window uses `titleBarStyle:"hidden"` with `titleBarOverlay` and `autoHideMenuBar:true`. Minimum window size comes from a variable (`minWidth:_?.width`); the numeric value was not recovered (unknown).

## 3. Top-level routes (webview router) [O]

Extracted `path:"…"` literals across chunks (168 total; ChatGPT-consumer routes omitted here only where unrelated to Codex, full list in `web_routes.txt`):

Codex/coding: `/local/:conversationId` (local Codex thread), `/remote/:taskId` (cloud task), `/diff`, `/plan-summary`, `/pull-requests`, `/automations`, `/scheduled`, `/scheduled/:automationId`, `/inbox`, `/skills`, `/plugins`, `/plugins/:pluginId/app/:toolName`, `/projects`, `/remote-connections`, `/archive`, `/first-run`, `/welcome`, `/login`, `/select-workspace`, `/avatar-overlay`, `/spotlight`, `/mission-control`, `/cloud-environments/new`, `/codex-mobile`, `:locale?/codex/open-app`, `/settings`, `/settings/*` (section slugs, §5), `/settings/plugins-settings/hosts/:hostId/plugins/:pluginId`, `/settings/teams/:teamId`.

Plugin sub-routes (relative): `:pluginId`, `:pluginId/edit`, `:pluginId/permissions`, `:pluginId/sync`, `:pluginId/skills/:skillName`, `:pluginId/apps/:appId`, `:pluginId/apps/:appId/permissions`, `:pluginId/apps/:appId/sync`, `hosts/:hostId/plugins/:pluginId`.

Settings sub-routes (relative): `connections/:connectionsTab`, `connections/:connectionsTab/:connectionsAction`, `code-review/repositories/:repositoryId`, `cloud-environments/*`, `browser-use/{bookmarks,contact-info,downloads,extensions,history,passwords,site-settings/*}`, `computer-use/messages`, `open-source-licenses`, `edit/:section`.

ChatGPT surfaces sharing the shell: `/c/:conversationId`, `/g/:projectId/project`, `/gpts`, `/library/*`, `/space/*`, `/sites/:projectId/*`, `/dots`, `/voice`, `/shopping`, `/meetings`, `/work`, `/explore`, `/profile`, others in `web_routes.txt`.

Deep links (protocol `codex:` registered in `AppxManifest.xml` with `--single-argument %1`): `codex://launch`, `codex://settings/connections`, `codex://space`, `codex://dots`, `codex://dots/import`, `codex://sites/edit`, `codex://health`. File associations: `.skill` (codex-file), `.csv .docx .pptx .tsv .xls .xlsm .xlsx` (spreadsheet). Explorer folder context verb `OpenProjectInCodex`.

## 4. Main app chrome [O for names, layout unknown]

- **Sidebar** (`sidebarElectron.*`, 274 strings): New chat, Search, Projects nav, Chats (recents), Pinned, Unreads/Priority "Activity view" (filters Priority/Work/Chat/Pinned/Scheduled), custom sections (create/rename/remove), per-thread menu (Pin, Rename, Archive, Mark read/unread, Permanently delete, Open in Explorer), per-project menu (Archive all, Remove project). Nav rail destinations: Code Review, Library, Sites, Plugins, Skills, Security, Agents, Images, GPTs, Settings; rail items can be reordered by drag.
- **Thread view**: transcript items (agent message, reasoning summary, command execution with output, file change/patch, MCP tool call, plan/todo list, web search, image generation), approval cards, find bar (`codex.threadFindBar`), side chat, subagent threads, goal, context-usage indicator.
- **Composer** (`composer.*`, 1,241 strings): model picker with reasoning efforts `none, minimal, low ("Light"), medium, high, xhigh ("Extra High"), max, ultra, persistent`; speed tier (fast); permissions menu (Default / Full access / Custom); work location (Local, New local worktree, Remote host, Cloud); local environment picker; plan mode; attachments (files/folders, photos, appshot); dictation; voice; slash commands: `/new /chat /fork /side /compact /goal /init /mcp /memories /model /reasoning /speed /personality /plan /project /rename /archive /delete /star /status /usage /feedback /worktree /ide-context /pet /auto-review-denials` (from `composer.<x>SlashCommand.*` ids; exact command spellings partly inferred from id names).
- **Workspace panels**: Changes/review panel (unified/split diff, last turn vs git-based), terminal (node-pty/ConPTY), file tree navigation panel, in-app browser sidebar with annotation/comment overlay, artifact tabs (Pages, presentations, spreadsheets, PDFs, LaTeX), full view tab layout, pinned summary.
- **Overlays**: Spotlight (Alt+K), Mini/pet avatar overlay (Alt+Space), global dictation window, screenshot overlay, quick chat, command menu (unified search), keyboard shortcuts sheet (Ctrl+/).

## 5. Settings navigation [O]

Source: `webview/.../async/468418.c5aae49ae7.js` (ordered slug list `eW` and groups `eF`) and labels in `107421.99c8f0e46c.js`. Route form `/settings/<slug>`. Back button "Back to app"; collapsible settings nav.

| Group | slugs (label) |
|---|---|
| Profile | `profile` (Profile) |
| Account | `security`, `account`, `parental-controls`, `trusted-contact`, `safety` (Safety & wellbeing), `usage` (Usage & billing / Usage), `billing`, `analytics`, `consumer-view`, `usage-code-review` |
| App | `general-settings` (General), `appearance`, `notifications`, `voice`, `agent` (Configuration), `personalization`, `pets`, `keyboard-shortcuts`, `debug` |
| Data & Privacy | `import`, `data-controls`, `archived-chats`, `ads-controls`, `storage` (Device storage), `agreements` |
| Teams | `teams`, `teams/:teamId` |
| Integrations | `plugins-settings` (Plugins; tabs incl. `?tab=mcps`), `file-type-handlers` (Viewers), `rosalind`, `passwords`, `computer-use`, `chronicle` (Computer history), `appshots`, `codex-micro`, `mcp-settings` (MCP servers), `skills-settings` (Skills), `browser-use` (Browser), `cloud-computer`, `extension` ({browser} extension) |
| Coding | `hooks-settings` (Hooks), `gateways` (Model Providers), `connections` (Remotes/SSH/WSL), `cloud-settings`, `codex-cloud`, `cloud-environments`, `code-review`, `git-settings` (Git), `local-environments` (Environments), `environments`, `worktrees` |

Redirects [O]: `local-environments` → `worktrees?tab=environments` and `cloud-settings` → `cloud-environments?tab=preferences` when the slug is not in the visible set; `mcp-settings` → `plugins-settings?tab=mcps` when Plugins is visible. Visibility of each slug depends on account type, platform and Statsig gates (gate names unknown per slug).

### 5.1 Section contents (labels observed; control type inferred from label/option strings)

- **General**: App language (select, Auto detect; `localeOverride`), Default file open destination (select of detected IDEs/terminals, icons in `webview/apps/*.png`), Integrated terminal shell (PowerShell/Command Prompt/Git Bash/WSL), Agent environment (Windows native / WSL, legacy WSL deprecated), Web URL and link open destination (in-app browser / default browser), Launch at login (Windows startup task, "Open Startup Apps"), In-app updates / Update app when idle, Desktop app beta features, Confirm before closing (Never / Close shortcut only / Always), Prevent sleep while running, Folder for chats outside projects (Change/Reset), Automatically archive inactive chats (Never / N days), Compress local chat history, Full view by default, Composer group: Follow-up behavior (Queue / Steer; default steer), Enter behavior (Enter / Ctrl+Enter for multiline / Ctrl+Enter always), Plain text composer, Show context usage, Show educational tips, Show predictions; Review delivery (Inline / Detached); Import work from other AI apps; Experimental features (Beta) list from `experimentalFeature/list` with toggles (e.g. Request user input); Plugins toggle; Cloud preferences (diff view unified/split, branch format `codex/{pattern}` with validation); GPU tearing debug toggles (gated).
- **Appearance**: Color mode (System/Light/Dark), Separate light and dark modes, theme preset, Accent, Background, Foreground, Contrast, Translucent sidebar, UI font + style, Content font, Code font + style, Code theme per variant, import/export theme share string, UI font size (px, default 14), Code font size (px, default 12), Diff markers (Color / +/−), Reduce motion (System/On/Off), Use pointer cursors, Font smoothing (macOS), Dock icon (macOS), Pages content font size (default 15) and smart punctuation, Reset to default.
- **Notifications**: Desktop notifications: sound (default/classic/none/macOS sounds/custom file), turn completion (Off / When unfocused / Always), permission requests, questions, dot messages; ChatGPT notifications; Slack notifications.
- **Voice**: voice picker with previews, Screen context, Voice chat hotkey, Dictation hotkeys (hold / single-tap), dictation sounds, lower other app audio, always show live transcription, dictation dictionary, microphone input, recording history.
- **Configuration (`agent`)**: Configuration scope (User config / Project config `{repoName}` / Admin config, "Open config.toml"); Approval policy (Untrusted / On failure / On request / Never); Sandbox (Read only / Workspace write / Full access); Allow network access (workspace-write only); Web search (Disabled / Cached / Indexed / Live); Output detail = model verbosity (Low/Medium/High/Model default); Reasoning summary (Auto/Concise/Detailed/None); Show custom permission options; Permissions mode (Default permissions always shown; Show Full access in the composer, with confirm dialog); Speed; Available reasoning levels (multi-select); Homepage ambient suggestions; Workspace tools (bundled Node/Python runtime: version, Diagnose, Reinstall, Cancel); Import external agent config (AGENTS.md, skills, settings from other agents); Custom config.toml settings. Admin-managed values show "Managed by admin policy". Writes go through app-server `config/value/write` / `config/batchWrite`.
- **Personalization**: Codex instructions / Custom instructions, AGENTS.md, Codex memory (memory status/reset).
- **Keyboard shortcuts**: searchable list by text or keystroke, section filters (Voice, Dots, Documents, Browsers, Coding, Other), per-command rebinding, number groups (tabs 1–9, chats 1–9, recent chats 1–6), Send message behavior, external-browser link modifier, Reset all. Default bindings in §7.
- **MCP servers**: list of servers (own and "From plugins"), enable toggle, Authenticate (OAuth; client registration Auto / CIMD / DCR), restart; detail form: Name, Type (STDIO / Streamable HTTP), Command, Arguments, Environment variables, Env var passthrough, Working directory, URL, Bearer token env var, Headers; Uninstall; MCP Apps data (clear site data).
- **Plugins / Skills**: marketplaces (add from GitHub repo, Git URL or local folder; source, git ref, sparse paths; upgrade/remove), plugin list/search/install/uninstall, per-plugin skills and apps, permissions, sync, share; Skills list/search with enable toggles (`skills/config/write`).
- **Hooks**: events PreModelRequest, PostModelRequest, PreToolUse, PermissionRequest, PostToolUse, PreCompact, PostCompact, SessionStart, SessionEnd, UserPromptSubmit, SubagentStart, SubagentStop, Stop, Interrupt; per hook: source, hook type, handler (Command / MCP server+tool / Prompt / Agent), matcher, timeout; trust review ("New hook", "Hook changed since last trusted"); managed hooks always on.
- **Model Providers (`gateways`)**: provider/gateway list (OpenAI built-in), Add, Edit, View configuration, Test connection, Switch provider, Delete (requires replacement), Bedrock (API key or access key/secret/session token, region), GCP (service-account JSON path), profiles; restart prompt. Backed by `modelProvider/list`, `modelProvider/config/write`, `account/bedrock/*`, `account/gcp/setup`, `account/gatewayOAuth/*`.
- **Git**: Branch prefix (default `codex/`), Always force push (`--force-with-lease`), Create draft PRs (default on), PR merge method (Merge/Squash), PR poll interval (15–300 s), Commit instructions, PR instructions, Git-based review toggle, sidebar PR icons, Worktree root.
- **Worktrees** (tabs General / Environments): Fetch before creating worktrees, Automatically delete old worktrees (with recovery snapshot), Worktrees to keep, Ask before deleting, default creation preference (ask), managed worktree inventory with linked chats.
- **Environments (local)**: environment catalog per project, setup script ("Runs at the project root on worktree creation"), cleanup script, actions (name, command, icon tool/run/debug/test, platforms) shown in the header, stored under `.codex/environments` in the project [I from string "Check .codex/environments for a setup script"].
- **Connections (Remotes)**: SSH connections (add/edit, parsed with `ssh-config`), WSL distributions, remote-control pairing (devices that can control this machine), status Connected/Connecting/Offline/Requires authorization; backed by `remoteControl/*`.
- **Code Review**, **Cloud environments**, **Codex Cloud**, **Usage & billing** (5-hour/weekly/monthly limits, resets), **Computer use** (app permissions, Messages read/send approvals), **Browser** (import from browser, extensions, passwords, site settings, CDP developer mode, downloads), **Computer history (chronicle)**, **Appshots**, **Pets**, **Codex Micro** (hardware keypad), **Archived chats**, **Device storage** (clean up old chats), **Data controls**, **Debug**: labels observed (see `messages.tsv` prefixes `settings.<group>.`), behavior mostly server-backed and out of codic scope [D].

## 6. Desktop settings registry (complete as extracted) [O]

The main process defines every desktop setting with `{agentAccess, default, description, key, schema}` and a storage kind. Factory mapping verified in `sqlite-writer.js`: `lE` → `hostStorage.kind:"configuration"`, `lk` → `"global-state"`, `lx` → `"persisted-atom"`; the same records in `early-bootstrap.js` use `n5.IZ`, `n5.KF`, `n5.at` respectively (cross-checked on `runCodexInWsl`, `git-branch-prefix`).

Storage locations:
- **configuration**: `$CODEX_HOME/config.toml`, table `[desktop]`, key = the `key` column [O: settings store constructed with `join(codexHome,"config.toml")` and reads `parse(toml).desktop`, `early-bootstrap-404-*.js` @~943k and @~954k].
- **global-state**: `.codex-global-state.json`, migrated to `.codex-global-state.sqlite` [O names; directory inferred as Electron `userData` = `%APPDATA%/Codex`; unverified because the folder was access-denied].
- **persisted-atom**: inside global state under key `electron-persisted-atom-state`, synced to renderers with `persisted-atom-sync` / `persisted-atom-update` / `persisted-atom-updated` messages [O].
- `agentAccess` (`read-write`, `read-only`, `hidden`) controls whether the agent may read or change the setting through app tools [I from name and the "Allow Codex to change its settings?" confirmation strings].

Rows where the minifier merged neighbouring objects show "(unparsed)"; their real defaults are listed in §6.1.

| key | storage | agentAccess | default | schema (minified) | description |
|---|---|---|---|---|---|
| git-branch-prefix | global-state: .codex-global-state.* | read-write | "codex/" | n4.JV | Prefix for branches Codex creates |
| git-always-force-push | global-state: .codex-global-state.* | read-write | false | n4.uf | Whether Codex always force-pushes branches |
| git-create-pull-request-as-draft | global-state: .codex-global-state.* | read-write | true | n4.uf | Whether Codex creates pull requests as drafts |
| git-pull-request-merge-method | global-state: .codex-global-state.* | read-write | "merge" | o.k5n(["merge","squash"]) | Preferred pull request merge method |
| git-pr-poll-interval-seconds | global-state: .codex-global-state.* | read-write | 15 | o.aig().int().min(15).max(300) | Minimum interval in seconds for automatic pull request refreshes (15\u2013300). Explicit refreshes remain immediate. |
| git-review-mode | global-state: .codex-global-state.* | read-write | "full" | o.k5n(["full","last-turn-only"]) | Whether Git Review uses all sources or only recorded Last Turn changes |
| git-show-sidebar-pr-icons | global-state: .codex-global-state.* | read-write | undefined | n4.uf | Whether sidebar pull request icons are shown |
| git-worktree-root | global-state: .codex-global-state.* | read-write | "" | n4.JV | Directory where Codex creates managed git worktrees |
| git-commit-instructions | global-state: .codex-global-state.* | read-only | "" | n4.JV | Custom git commit instructions |
| git-pr-instructions | global-state: .codex-global-state.* | read-only | "" | n4.JV | Custom pull request instructions |
| worktree-auto-cleanup-enabled | global-state: .codex-global-state.* | hidden | (unparsed; see unknowns) | n4.uf | Whether Codex automatically cleans up old worktrees |
| worktree-keep-count | global-state: .codex-global-state.* | hidden | (unparsed; see unknowns) | o.aig().int().min(1) | How many recent worktrees Codex keeps |
| ambient-suggestions-enabled | global-state: .codex-global-state.* | read-write | true | n4.uf | Whether home-page ambient suggestions are enabled |
| appearanceTheme | configuration: config.toml [desktop].<key> | read-write | "system" | o.k5n(["system","light","dark"]) | Preferred app appearance mode |
| appearanceLightChromeTheme | configuration: config.toml [desktop].<key> | read-write | undefined | n4.wV.optional() | Chrome theme used in light mode |
| appearanceDarkChromeTheme | configuration: config.toml [desktop].<key> | read-write | undefined | n4.wV.optional() | Chrome theme used in dark mode |
| appearanceLightCodeThemeId | configuration: config.toml [desktop].<key> | read-write | r3.Rg.CODEX | n4.PK | Code theme used in light mode |
| appearanceDarkCodeThemeId | configuration: config.toml [desktop].<key> | read-write | r3.Rg.CODEX | n4.PK | Code theme used in dark mode |
| appearanceDiffMarkerStyle | configuration: config.toml [desktop].<key> | read-write | "color" | o.k5n(["color","symbols"]) | Diff marker style used in code review surfaces |
| sansFontSize | configuration: config.toml [desktop].<key> | read-write | 14 | o.aig().min(r4).max(r5) | Base UI font size |
| codeFontSize | configuration: config.toml [desktop].<key> | read-write | 12 | o.aig().min(r6).max(r9) | Code font size |
| useOpenAISans | configuration: config.toml [desktop].<key> | hidden | true | n4.uf | Whether enrolled ChatGPT Web accounts use OpenAI Sans |
| useFontSmoothing | configuration: config.toml [desktop].<key> | read-write | true | n4.uf | Whether font smoothing is enabled |
| usePointerCursors | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether interactive controls use pointer cursors |
| reduced-motion-preference | global-state: .codex-global-state.* | read-write | (unparsed; see unknowns) | o.k5n(["system","on","off"]) | Whether Codex reduces interface motion |
| appshotAlwaysSendToMini | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether global shortcut appshots prefer Mini when it is visible |
| appshotDestination | configuration: config.toml [desktop].<key> | read-write | "automatic" | o.k5n(["automatic","last-chat","new-chat"]) | Where global shortcut appshots are attached |
| appshotSoundEnabled | configuration: config.toml [desktop].<key> | read-write | true | n4.uf | Whether appshots play a sound effect |
| browser-bookmarks-bar-visibility | persisted-atom: global-state key electron-persisted-atom-state | hidden | "new-tab" | o.k5n(["never","always","new-tab"]) | When the in-app browser bookmarks bar is visible |
| browser-annotation-markers-visible | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | o.zMY() | Whether saved annotations show markers on browser pages |
| browser-extensions-toolbar-visible | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | o.zMY() | Whether the extensions puzzle button is pinned to the browser toolbar |
| browser-show-device-toolbar-in-new-tabs | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Whether new browser tabs show the device toolbar |
| browser-show-full-url | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Whether the in-app browser address bar shows the full URL |
| browser-annotation-screenshots-mode | global-state: .codex-global-state.* | read-write | nQ.PN | o.k5n(["always","necessary"]) | When browser annotation screenshots are included |
| browser-disabled-site-annotation-hostnames | persisted-atom: global-state key electron-persisted-atom-state | hidden | [] | o.YOg(o.YjP()) | Hostnames where custom site annotation features are disabled |
| browser-site-annotation-permission-answered-hostnames | persisted-atom: global-state key electron-persisted-atom-state | hidden | [] | o.YOg(o.YjP()) | Hostnames whose site annotation permission prompt the user answered |
| code-navigation-enabled | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | o.zMY() | Whether Code Navigation can start language servers |
| paused-language-server-languages | global-state: .codex-global-state.* | hidden | (unparsed; see unknowns) | o.YOg(o.YjP().transform(oa)) | Languages with Code Navigation turned off |
| codex-micro-agent-source | global-state: .codex-global-state.* | hidden | "recent" | S | Task source for Codex Micro agent keys |
| codex-micro-single-tap-agent-keys | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Whether Codex Micro agent keys open assigned conversations with a single tap |
| codex-micro-layout | global-state: .codex-global-state.* | hidden | {version:1,slots:{ACT06:{keycapId:"FAST"},ACT07:{keycapId:"APPR"},ACT08:{keycapI | C | Configured action-key layout for Codex Micro |
| codex-micro-lighting-brightness | persisted-atom: global-state key electron-persisted-atom-state | hidden | 100 | g | Brightness of Codex Micro lighting |
| codex-micro-lights-off-when-locked | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Turn off Micro lighting while the computer is locked |
| codex-micro-lighting-auto-off | persisted-atom: global-state key electron-persisted-atom-state | hidden | "3-minutes" | h | When Codex Micro lighting turns off after inactivity |
| computerUseAlwaysHidePictureInPicture | configuration: config.toml [desktop].<key> | hidden | false | n4.uf | Whether Computer Use picture in picture is always hidden |
| confirm-before-close | persisted-atom: global-state key electron-persisted-atom-state | read-write | "keyboardOnly" | o.k5n(["never","keyboardOnly","always"]) | When to ask for confirmation before closing a desktop window |
| agent-usage-reset-enabled | persisted-atom: global-state key electron-persisted-atom-state | read-only | false | n4.uf | Whether Codex can use usage resets after explicit user authorization |
| mcp_startup_authentication | persisted-atom: global-state key electron-persisted-atom-state | read-only | false | n4.uf | Whether to prompt for MCP authentication at startup |
| gateway_auto_reauth | persisted-atom: global-state key electron-persisted-atom-state | read-only | true | n4.uf | Automatically open browser sign-in when the configured gateway needs reauthentication |
| primary-number-shortcut-target | persisted-atom: global-state key electron-persisted-atom-state | read-write | "tabs" | o.k5n(["sidebar","tabs"]) | Whether primary-modifier number shortcuts select sidebar tasks or tabs |
| default-workspace-full-view | persisted-atom: global-state key electron-persisted-atom-state | read-write | false | n4.uf | Whether new tasks start with the workspace in full view |
| autoInstallUpdatesWhenIdle | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Restart the desktop app to install updates when the computer is inactive |
| mac-menu-bar-enabled | global-state: .codex-global-state.* | hidden | (unparsed; see unknowns) | n4.uf | Whether the macOS menu bar is shown |
| chronicle-menu-bar-indicator-enabled | persisted-atom: global-state key electron-persisted-atom-state | read-write | true | n4.uf | Whether the macOS menu bar shows the Computer History recording indicator |
| open-in-target-preferences | global-state: .codex-global-state.* | read-write | {} | o.Ikc({global:o.YjP().optional(),perPath:o.g1P(o.YjP(),o.YjP()).optional() | Preferred targets for opening paths |
| open-link-in-target-preference | configuration: config.toml [desktop].<key> | read-write | om.u | o.k5n(["in-app-browser","external-browser"]) | Preferred target for opening links |
| external-browser-link-shortcut | configuration: config.toml [desktop].<key> | read-write | "primary" | o.k5n(["unassigned","primary","alt","primary-shift"]) | Modifier-click shortcut for opening web links in the default browser |
| open-local-url-in-target-preference | configuration: config.toml [desktop].<key> | read-write | om.u | o.k5n(["in-app-browser","external-browser"]) | Preferred target for opening local URLs |
| custom_file_handlers | configuration: config.toml [desktop].<key> | read-write | {} | oh | Custom file handlers for opening files from Codex App |
| external-agent-import-sync-enabled | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | n4.uf | Whether imported content is automatically kept in sync |
| external-agent-import-sync-item-types | persisted-atom: global-state key electron-persisted-atom-state | hidden | null | o.KCZ([o.euz("all"),ox]).nullable() | Automatically sync all categories, including categories found later, or only selected categories; unset preferences retain the original import selections |
| preferred-file-viewers | persisted-atom: global-state key electron-persisted-atom-state | hidden | {} | o.g1P(o.YjP(),o.YjP()) | Preferred viewers by host and file extension for files opened by the user |
| autoArchiveAfterDays | configuration: config.toml [desktop].<key> | read-write | 0 | o.aig().int().nonnegative() | Number of inactive days before local chats are automatically archived; 0 disables auto-archive |
| latex-auto-compile | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | n4.uf | Whether LaTeX documents compile automatically while editing |
| sidebar-show-projects-in-recents | persisted-atom: global-state key electron-persisted-atom-state | read-write | true | n4.uf | Whether project chats also appear in Recents when grouped by project |
| dictationSoundsEnabled | configuration: config.toml [desktop].<key> | read-write | true | n4.uf | Whether sounds play when dictation starts and stops |
| dictationPlaybackDuckingEnabled | configuration: config.toml [desktop].<key> | read-write | true | n4.uf | Whether dictation lowers the volume of other applications |
| dictationAlwaysShowLiveTranscription | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether dictation always starts with live transcription visible |
| dictationDictionary | configuration: config.toml [desktop].<key> | read-write | [] | o.YOg(o.YjP()) | Custom dictation dictionary entries |
| microphoneInputDeviceId | configuration: config.toml [desktop].<key> | hidden | null | o.YjP().min(1).nullable() | Preferred microphone input device for voice and dictation |
| audioOutputDeviceId | configuration: config.toml [desktop].<key> | hidden | null | o.YjP().min(1).nullable() | Preferred audio output device for voice calls |
| followUpQueueMode | configuration: config.toml [desktop].<key> | read-write | "steer" | o.k5n(["queue","steer","interrupt"]) | How follow-up prompts behave while a turn is running |
| composerEnterBehavior | configuration: config.toml [desktop].<key> | read-write | "enter" | o.k5n(om.C) | How Enter behaves in the composer |
| composerPlainTextMode | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether the composer and sent Codex prompts display code, Markdown, and links as literal text |
| show-context-window-usage | persisted-atom: global-state key electron-persisted-atom-state | read-write | false | n4.uf | Whether context window usage is shown in the composer |
| show-educational-tips | persisted-atom: global-state key electron-persisted-atom-state | read-write | true | n4.uf | Whether educational tips are shown above the composer |
| reviewDelivery | configuration: config.toml [desktop].<key> | read-write | "inline" | o.k5n(["inline","detached"]) | How code review results are delivered |
| localeOverride | configuration: config.toml [desktop].<key> | read-write | null | n4.S4 | Explicit locale override |
| defaultProjectParent | configuration: config.toml [desktop].<key> | hidden | null | o.YjP().refine(nL.cx,"Default project parent must be absolute").nullable() | Parent folder for new local projects created with Start from scratch. |
| projectlessWorkspaceRoot | configuration: config.toml [desktop].<key> | hidden | null | o.YjP().refine(nL.cx,"Projectless chat folder must be absolute").nullable() | The location where tasks started outside of projects store their data by default. |
| preventSleepWhileRunning | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether the machine stays awake while Codex is running |
| keepRemoteControlAwakeWhilePluggedIn | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Whether remote control keeps this computer awake while plugged in |
| integratedTerminalShell | configuration: config.toml [desktop].<key> | read-write | undefined | o.k5n(["powershell","commandPrompt","gitBash","wsl"]) | Preferred integrated terminal shell |
| runCodexInWindowsSubsystemForLinux | configuration: config.toml [desktop].<key> | hidden | false | n4.uf | Whether Codex runs inside WSL on Windows |
| notifications-sound | persisted-atom: global-state key electron-persisted-atom-state | read-write | "default" | o_ | Sound for all desktop task notifications; custom files must be imported on this computer |
| notifications-turn-mode | global-state: .codex-global-state.* | read-write | "unfocused" | o.k5n(["off","unfocused","always"]) | When turn-completion notifications are shown |
| notifications-permissions-enabled | global-state: .codex-global-state.* | read-write | true | n4.uf | Whether permission notifications are shown |
| notifications-questions-enabled | global-state: .codex-global-state.* | read-write | true | n4.uf | Whether question notifications are shown |
| notifications-dot-enabled | global-state: .codex-global-state.* | read-write | true | n4.uf | Whether dot message notifications are shown |
| pagesFontSize | configuration: config.toml [desktop].<key> | read-write | 15 | oI | Base font size for Page text |
| pagesFullWidth | configuration: config.toml [desktop].<key> | read-write | false | n4.uf | Display Pages using the full available width for this viewer |
| pagesSmartPunctuationEnabled | configuration: config.toml [desktop].<key> | read-write | true | n4.uf | Automatically convert quotes, dashes, ellipses, arrows, and math symbols while typing in Pages |
| profile-pets-by-account | persisted-atom: global-state key electron-persisted-atom-state | hidden | {} | o.g1P(o.YjP(),o.Ikc({enabled:o.zMY(),petId:o.YjP().nullable(),displayName:o.YjP( | Local profile pet selection for each signed-in user and workspace |
| profile-display-options-by-user-id | persisted-atom: global-state key electron-persisted-atom-state | hidden | {} | o.g1P(o.YjP(),oA) | Local profile section visibility for each signed-in user |
| selected-avatar-id | persisted-atom: global-state key electron-persisted-atom-state | read-write | (unparsed; see unknowns) | n4.S4 | Selected Codex avatar |
| avatar-overlay-mascot-width-px | persisted-atom: global-state key electron-persisted-atom-state | read-write | 112 | o.aig().int().min(80).max(224) | Size of the floating Codex pet |
| avatar-overlay-pet-visible | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | o.zMY() | Whether the floating Codex pet is visible above its controls |
| pet-visibility | persisted-atom: global-state key electron-persisted-atom-state | read-write | "always-visible" | o.k5n(["always-visible","on-demand"]) | Whether Mini stays visible or hides when you click away |
| realtimeVoiceScreenContextEnabled | configuration: config.toml [desktop].<key> | hidden | true | n4.uf | Whether realtime voice can inspect the foreground app when the user refers to screen content |
| toys-audio-visualizer-enabled | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Whether conversation navigation rails react to system playback audio |
| toys-confetti-enabled | persisted-atom: global-state key electron-persisted-atom-state | hidden | false | o.zMY() | Whether Codex can show confetti celebrations in the app window |
| code-review-git-hosting-provider | persisted-atom: global-state key electron-persisted-atom-state | hidden | "github" | oo | Selected code hosting provider for Code Review |
| code-review-gitlab-connector-id | persisted-atom: global-state key electron-persisted-atom-state | hidden | null | o.YjP().trim().min(1).nullable() | GitLab connection used by Code Review; unset uses gitlab.com |
| code-review-github-connection | persisted-atom: global-state key electron-persisted-atom-state | hidden | null | or | GitHub connection used by Code Review; unset uses github.com |
| code-review-sidebar-sections | persisted-atom: global-state key electron-persisted-atom-state | hidden | ["waiting_for_review","needs_my_review","needs_my_teams_review"] | ol | Visible sections in the Code Review sidebar |
| code-review-sidebar-layout | persisted-atom: global-state key electron-persisted-atom-state | hidden | "detailed" | o.k5n(["compact","detailed"]) | Layout of pull requests in the Code Review sidebar |
| code-review-github-link-target | persisted-atom: global-state key electron-persisted-atom-state | hidden | "github" | o.k5n(["code-review-tab","github"]) | Where pull request and merge request links open |
| code-review-copy-link-target | persisted-atom: global-state key electron-persisted-atom-state | hidden | "chatgpt" | os | Which link Code Review copies for a pull request or merge request |
| code-review-local-instructions | persisted-atom: global-state key electron-persisted-atom-state | read-only | "" | o.YjP() | Personal instructions for private code reviews you start |
| composer-predictions-enabled | persisted-atom: global-state key electron-persisted-atom-state | hidden | true | n4.uf | Whether the composer predicts the user's next message |


### 6.1 Defaults for rows the extractor could not parse, plus settings defined with a variable key [O]

| key | storage | access | default | description |
|---|---|---|---|---|
| worktree-default-creation-preference (`WORKTREE_DEFAULT_CREATION_PREFERENCE`) | global-state | read-only | "ask" | Default for creating managed worktrees for file edits |
| worktree-repository-preferences | global-state | hidden | [] | Per-repo worktree permissions per host |
| worktree-upstream-refresh-mode | global-state | hidden | constant `nQ.sT` (value unknown) | How Codex refreshes upstream before creating worktrees |
| worktree-auto-cleanup-enabled | global-state | hidden | unknown (merged) | Auto clean up old worktrees |
| worktree-keep-count | global-state | hidden | unknown (merged), int ≥ 1 | How many recent worktrees to keep |
| worktree-confirm-before-delete | global-state | hidden | true | Ask before manually deleting a worktree |
| dock-icon-preference | global-state | read-write | "app-default" | macOS Dock icon |
| reduced-motion-preference | global-state | read-write | unknown (merged), enum system/on/off | Reduce motion |
| debug-chrome-pages-enabled | global-state | hidden | false | Browser Use may open chrome:// diagnostics |
| browser-download-directory | global-state | hidden | null | In-app browser download folder |
| browser-download-prompt-enabled | global-state | hidden | false | Ask where to save each download |
| paused-language-server-projects | global-state | hidden | [] | Projects with Code Navigation off |
| paused-language-server-languages | global-state | hidden | [] | Languages with Code Navigation off |
| mac-menu-bar-enabled | global-state | hidden | unknown (merged) | macOS menu bar |
| desktop app beta preferences by account (`appBetaPreferencesByAccountId`) | global-state | hidden | {} | Beta feature prefs per account |
| default service tier (`rQ`, key name minified) | persisted-atom | read-write | null | Preferred model speed tier |
| selected-avatar-id | persisted-atom | read-write | unknown (merged) | Selected Codex avatar |
| daybreak-enabled / chatgpt daybreak | persisted-atom | hidden | null | Saved Daybreak choice per workspace |

Also observed: global-state keys `SELECTED_PROJECT`, `LOCAL_PROJECTS`, `REMOTE_CONNECTION_AUTO_CONNECT_BY_HOST_ID`, `OPEN_IN_TARGET_PREFERENCES`, `STATSIG_STABLE_ID` (in `statsig-state.json` under userData), pinned threads, custom sidebar sections (`sections`, `collapsedSectionIds`, `sectionOrder`). Reasoning effort enum (sqlite-writer `pE`): `none, minimal, low, medium, high, xhigh, max, ultra, persistent`.

## 7. Command registry and default keybindings [O]

From the shared command table in `webview/.../async/992878.a005cf454b.js` (152 commands). Bindings shown are the `electron.defaultKeybindings` where present, else the `browser` bindings. All are user-rebindable from Settings → Keyboard shortcuts. A few entries list both macOS and Windows variants; `CmdOrCtrl` resolves to Ctrl on Windows.


| id | title | menu title | default keybindings (electron, else browser) | availableIn |
|---|---|---|---|---|
| spotlightSearch | Spotlight search |  | Alt+K |  |
| toggleNotch | Toggle Notch | Toggle Notch | Alt+C |  |
| notchVoice | Voice in Mini | Voice in Notch | Alt+V |  |
| screenshotToCurrentChat | Screenshot selection to current chat |  | Control+Shift+4 |  |
| screenshotToNewChat | Screenshot selection to new chat |  | Control+Alt+Shift+4 |  |
| globalDictationHold | Global hold-to-dictate |  |  |  |
| globalDictationSingleTap | Global tap-to-dictate |  |  |  |
| realtimeVoice | Voice Chat hotkey |  |  |  |
| newTask | New chat | New Chat | CmdOrCtrl+N \| CmdOrCtrl+Shift+O |  |
| newProjectlessTask | New standalone chat | New standalone chat | CmdOrCtrl+Alt+O | electron |
| temporaryChat | New Temporary Chat | New Temporary Chat | CmdOrCtrl+Shift+N | electron |
| openThreadInNewWindow | Open in new window | Open in New Window |  |  |
| archiveThread | Archive chat | Archive chat | CmdOrCtrl+Shift+A |  |
| deleteOrbit | Delete {dot} |  |  | electron |
| deleteChat | Delete chat |  |  |  |
| markThreadUnread | Mark as unread |  | CmdOrCtrl+Shift+U | electron |
| toggleThreadPin | Toggle pin | Pin/unpin chat | CmdOrCtrl+Alt+P |  |
| copyConversationMarkdown | Copy as Markdown |  |  |  |
| copyLastCodeBlock | Copy last code block |  | CmdOrCtrl+Shift+; |  |
| openSideChat | Open side chat |  | CmdOrCtrl+Alt+S | electron |
| openControlWindow | Open control window |  |  |  |
| toggleDebugModal | Toggle debug panel |  | Ctrl+D | browser,electron,extension |
| undoAppAction | Undo last action |  | CmdOrCtrl+Z | electron |
| redoAppAction | Redo last action |  | Command+Shift+Z \| Ctrl+Y \| Ctrl+Shift+Z | electron |
| reopenClosedTab | Reopen closed panel tab |  | CmdOrCtrl+Shift+T | electron |
| composer.openModelPicker | Select effort |  | Ctrl+Shift+M |  |
| composer.openRecentModels | Open recent models |  | Ctrl+Command+M \| Alt+M |  |
| composer.openProjectPicker | Open project picker |  | CmdOrCtrl+Alt+Shift+O | browser,electron |
| composer.toggleDictation | Toggle composer inline dictation |  | CmdOrCtrl+Shift+D | browser,electron |
| composer.startVoiceMode | Toggle voice chat |  | Ctrl+Shift+V |  |
| realtimeVoice.toggleMicrophoneMute | Toggle Voice Chat microphone |  |  | electron |
| realtimeVoice.toggleOutputMute | Toggle Voice Chat audio |  |  | electron |
| realtimeVoice.endCall | End Voice Chat |  |  | electron |
| browser.toggleAnnotationMode | Toggle annotation mode |  | CmdOrCtrl+Shift+. | electron |
| browser.bookmarkPage | Bookmark page |  | CmdOrCtrl+D | electron |
| presentation.editLink | Add or edit slide link |  | CmdOrCtrl+K | browser,electron,extension |
| presentation.duplicateSelection | Duplicate presentation selection |  | CmdOrCtrl+D | browser,electron,extension |
| artifact.sendAnnotations | Send annotations |  | CmdOrCtrl+Enter | browser,electron |
| composer.submitInBackground | Send message in background |  | CmdOrCtrl+Enter | browser,electron |
| composer.submit | Send message |  |  |  |
| composer.steer | Steer prompt |  |  |  |
| composer.queue | Queue prompt |  |  |  |
| composer.clear | Clear prompt |  |  |  |
| composer.addPhotos | Add photos |  |  | electron |
| composer.captureAppshot | Capture appshot |  |  | electron |
| composer.addFiles | Attach files and folders |  |  | browser,electron |
| composer.toggleFastMode | Cycle speed |  |  |  |
| composer.increaseReasoningEffort | Increase reasoning effort |  |  |  |
| composer.decreaseReasoningEffort | Decrease reasoning effort |  |  |  |
| composer.cycleReasoningEffort | Cycle reasoning effort |  |  |  |
| composer.togglePlanMode | Toggle plan mode |  |  |  |
| composer.toggleWorktreeMode | Toggle Local/Worktree |  |  | electron |
| composer.cycleHost | Cycle host |  |  | electron |
| composer.toggleWorkRunLocation | Toggle Cloud/Local |  |  | electron |
| approval.approve | Approve request |  | Enter |  |
| approval.decline | Decline request |  | Escape |  |
| git.commit | Commit or push |  |  |  |
| git.createPullRequest | Create PR |  |  |  |
| git.createDraftPullRequest | Create draft PR |  |  |  |
| git.createBranch | Create branch |  |  |  |
| git.mergePullRequest | Merge PR |  |  |  |
| git.openPullRequest | Open PR on GitHub |  |  |  |
| git.toggleBlame | Toggle Git blame |  |  | electron |
| forkThread | Branch chat |  |  |  |
| openAvatarOverlay | Show Mini | Toggle Mini | Alt+Space \| Super+Alt+P | electron |
| searchChats | Switch chat\u2026 | Search Chats\u2026 |  | browser,electron |
| searchChatsPrevious | Switch chat (previous)\u2026 |  |  | electron |
| togglePriorityFilter | Toggle activity view |  | CmdOrCtrl+Alt+U | browser,electron |
| focusMainChat | Focus main chat |  | Alt+L | browser,electron |
| focusSideChat | Focus side chat |  |  | electron |
| toggleChatFocus | Switch chat focus |  | Ctrl+/ | electron |
| canvas.prompt | Canvas: Ask ChatGPT |  | / \| Shift+? | browser,electron,extension |
| copyPageLink | Copy document link |  | CmdOrCtrl+L | browser,electron,extension |
| focusPageBlockControls | Focus content controls |  | Shift+F10 | browser,electron,extension |
| page.addComment | Add Page comment |  | CmdOrCtrl+Alt+M | browser,electron,extension |
| page.formatNumberedList | Numbered list |  | CmdOrCtrl+Alt+4 \| CmdOrCtrl+Shift+9 | browser,electron |
| page.formatBulletedList | Bulleted list |  | CmdOrCtrl+Alt+5 \| CmdOrCtrl+Shift+8 | browser,electron |
| page.formatChecklist | Checklist |  | CmdOrCtrl+Alt+6 | browser,electron |
| openOrbit | Open your dot |  | CmdOrCtrl+. | browser,electron |
| toggleOmniDot | Toggle Omni Dot |  | CmdOrCtrl+Alt+. | browser,electron |
| nextThreadNeedingAttention | Next chat needing attention |  | CmdOrCtrl+Alt+A | electron |
| previousTab | Previous tab | Previous Tab | CmdOrCtrl+Shift+[ \| Command+Shift+[ \| Ctrl+Shift+Tab \| Ctrl+Shift+[ \| Ctrl+PageUp \| Ctrl+Shift+Tab | electron |
| previousThread | Previous sidebar item | Previous Sidebar Item | CmdOrCtrl+Alt+[ \| Command+Alt+[ \| Command+Alt+Left \| Ctrl+Alt+[ \| Ctrl+Alt+Left |  |
| previousRecentThread | Previous recently viewed chat |  |  | electron |
| nextTab | Next tab | Next Tab | CmdOrCtrl+Shift+] \| Command+Shift+] \| Ctrl+Tab \| Ctrl+Shift+] \| Ctrl+PageDown \| Ctrl+Tab | electron |
| nextThread | Next sidebar item | Next Sidebar Item | CmdOrCtrl+Alt+] \| Command+Alt+] \| Command+Alt+Right \| Ctrl+Alt+] \| Ctrl+Alt+Right |  |
| nextRecentThread | Next recently viewed chat |  |  | electron |
| recentThread1 | Go to recent chat 1 |  | CmdOrCtrl+Alt+1 | electron |
| recentThread2 | Go to recent chat 2 |  | CmdOrCtrl+Alt+2 | electron |
| recentThread3 | Go to recent chat 3 |  | CmdOrCtrl+Alt+3 | electron |
| recentThread4 | Go to recent chat 4 |  | CmdOrCtrl+Alt+4 | electron |
| recentThread5 | Go to recent chat 5 |  | CmdOrCtrl+Alt+5 | electron |
| recentThread6 | Go to recent chat 6 |  | CmdOrCtrl+Alt+6 | electron |
| switchToMode1 | Switch to Chat |  | Ctrl+1 \| Alt+1 | electron |
| switchToMode2 | Switch to Work |  | Ctrl+2 \| Alt+2 | electron |
| switchToMode3 | Switch to Codex |  | Ctrl+3 \| Alt+3 | electron |
| settings | Settings | Settings\u2026 | CmdOrCtrl+, |  |
| codexMicroSettings | Codex Micro setup |  |  | electron |
| mcpSettings | MCP |  |  |  |
| personalitySettings | Personality |  |  |  |
| importExternalAgent | Import from other AI apps |  |  | electron |
| importPrismToLocal | Import from Prism\u2026 |  |  | electron |
| keyboardShortcuts | Open keyboard shortcut settings |  |  |  |
| showKeyboardShortcuts | Show keyboard shortcuts | Keyboard Shortcuts | CmdOrCtrl+/ | browser,electron |
| clearAllUnreads | Clear all unreads |  | Shift+Escape | electron |
| manageTasks | Manage scheduled tasks |  |  |  |
| forceReloadSkills | Force reload skills |  |  |  |
| openSkills | Go to skills |  |  |  |
| newProject | New project | New Project\u2026 |  | electron |
| openFolder | Open folder | Open Folder\u2026 | CmdOrCtrl+O |  |
| toggleSidebar | Toggle sidebar | Toggle Sidebar | CmdOrCtrl+Shift+S \| CmdOrCtrl+B |  |
| toggleFileTreePanel | Toggle navigation panel | Toggle navigation panel | CmdOrCtrl+Shift+E | electron,browser |
| togglePinnedSummary | Toggle pinned summary | Toggle Pinned Summary |  |  |
| toggleTerminal | Open terminal | Open Terminal | Control+` \| CmdOrCtrl+J |  |
| newTab | New tab | New tab | CmdOrCtrl+T |  |
| closeOtherTabs | Close other tabs |  | CmdOrCtrl+Alt+W | electron |
| showWorkspaceTabView | Full view |  | CmdOrCtrl+Shift+F | electron,browser |
| stepWorkspaceLayout | Cycle workspace layout |  | CmdOrCtrl+Shift+B | electron |
| openReviewTab | Open Changes tab |  | Ctrl+Shift+G | electron,browser |
| toggleReviewTab | Toggle Changes |  |  | electron,browser |
| toggleSidePanel | Toggle Changes panel | Toggle Changes Panel | CmdOrCtrl+Alt+B |  |
| file.goToDefinition | Go to definition |  | F12 | electron |
| file.findReferences | Find usages |  | Shift+F12 | electron |
| file.navigateBack | Go back in file navigation |  | Control+- \| Control+Alt+- | electron |
| file.navigateForward | Go forward in file navigation |  | Control+Shift+- \| Control+Shift+- | electron |
| findInThread | Find | Find | CmdOrCtrl+F \| Command+F \| Ctrl+F |  |
| goToLine | Go to line |  | CmdOrCtrl+L | electron |
| focusBrowserAddressBar | Focus browser address bar | Focus Browser Address Bar | CmdOrCtrl+L |  |
| navigateBrowserBack | Browser back |  | Command+Left \| Alt+Left | electron |
| navigateBrowserForward | Browser forward |  | Command+Right \| Alt+Right | electron |
| navigateBack | Back | Back | CmdOrCtrl+[ \| MouseBack |  |
| navigateForward | Forward | Forward | CmdOrCtrl+] \| MouseForward |  |
| logOut | Log out | Log Out |  |  |
| feedback | Feedback |  |  |  |
| environmentAction1 | Environment action 1 |  |  |  |
| environmentAction2 | Environment action 2 |  |  |  |
| environmentAction3 | Environment action 3 |  |  |  |
| environmentAction4 | Environment action 4 |  |  |  |
| environmentAction5 | Environment action 5 |  |  |  |
| environmentAction6 | Environment action 6 |  |  |  |
| environmentAction7 | Environment action 7 |  |  |  |
| environmentAction8 | Environment action 8 |  |  |  |
| environmentAction9 | Environment action 9 |  |  |  |
| thread1 | Go to chat 1 | Go to Chat 1 | CmdOrCtrl+1 |  |
| thread2 | Go to chat 2 | Go to Chat 2 | CmdOrCtrl+2 |  |
| thread3 | Go to chat 3 | Go to Chat 3 | CmdOrCtrl+3 |  |
| thread4 | Go to chat 4 | Go to Chat 4 | CmdOrCtrl+4 |  |
| thread5 | Go to chat 5 | Go to Chat 5 | CmdOrCtrl+5 |  |
| thread6 | Go to chat 6 | Go to Chat 6 | CmdOrCtrl+6 |  |
| thread7 | Go to chat 7 | Go to Chat 7 | CmdOrCtrl+7 |  |
| thread8 | Go to chat 8 | Go to Chat 8 | CmdOrCtrl+8 |  |
| thread9 | Go to chat 9 | Go to Chat 9 | CmdOrCtrl+9 |  |


## 8. Responsiveness [unknown]

The webview uses Tailwind-style utility classes; breakpoints, container queries and minimum window size were not extracted in this pass (CSS scan of 14k assets timed out). Collapsible sidebar and collapsible settings nav are observed (`toggleSidebar`, `settings.nav.collapseSidebar`). For codic, responsive behavior is a design choice [D]: collapse sidebar below ~900 px, overlay side panels below ~700 px.

