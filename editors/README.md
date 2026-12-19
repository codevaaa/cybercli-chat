# Existing Codeva editor integrations

See [project skills and the editor workflow comparison](kiro-workflows.md) for the current command set and verification steps.

The editor is **MrCodevaa**. The website, account and normal chat product remain **Codeva**. This directory extends the live product; it does not introduce another provider router, account database or app repository.

`code-oss/` is the existing pinned checkout: tag `1.139.0`, commit `2242ebbb54efeeb0129e08e919e7e8d43033cd83`. `BASE.txt` contains that tag. `prepare.mjs` refuses another HEAD and applies `phase3-workbench.mjs`, Prism M branding and bundled `studio-client/`. These canonical files reproduce the changes; the nested upstream checkout remains ignored. Upstream licenses and source notices remain.

The original extension remains at `cybercoder/`, restored from existing `codevaaa/cybercoder` at `f567764a0bfec3281ac5bfafe5b20a91320c94bd`. Its original frozen build/package produced VSIX `0.6.2`. The bundled participant is a separate integration with the same backend, and does not replace that extension.

## Install and rebuild

Users install the artifact without cloning or needing this source directory. Run the single canonical command on its actual OS:

```sh
node scripts/package-ide.mjs windows
node scripts/package-ide.mjs macos
node scripts/package-ide.mjs linux
```

The packaging path, signing secrets, prerequisites, download/update feed and native tests are documented in `scripts/package-ide.md`. Windows uses a per-user Inno setup with Start Menu shortcut and uninstaller. Missing certificates do not prevent an unsigned build. Windows cannot certify native Mac/Linux artifacts.

For development of the existing checkout:

```powershell
node editors/prepare.mjs
node editors/verify.mjs
Set-Location editors/code-oss
npm ci
npm run compile
.\scripts\code.bat
```

The pinned source requires Node major 24 and Windows C++/ATL/Spectre/SDK prerequisites. They are installed on this host; the full workbench compile succeeded with zero TypeScript errors. The source dev workbench was launched and visually checked at wide and constrained pane widths; packaged-installer validation remains separate.

## Interface design

The editor uses the shared workbench theme for light/dark surfaces, Codeva terracotta actions, and keyboard focus. Welcome layout changes are applied by `phase3-workbench.mjs`; account and project sidebar styling lives in `studio-client/view.css`. See [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) for layout breakpoints and theme tokens. These presentation layers continue to use the existing native commands and Codeva APIs.

## Account and backend

`codeva.apiBaseUrl` defaults to `https://cybercli-api.onrender.com/api/v1`; `codeva.webUrl` defaults to `https://cybermindcli.info`. HTTPS is required outside explicit loopback development.

**Sign in to Codeva** opens the existing website. `auth.cjs` uses a one-use loopback listener, exact website Origin and random state; the website posts credentials in a form body. Access/refresh credentials stay in OS-backed SecretStorage. `session.cjs` refreshes through `/auth/ide-refresh` and protects sign-out/account-switch races. There is no provider-key login or manual JWT-paste input. This changed website callback and refresh route require deployment to the existing hosts before production login is certified.

The sidebar uses `/ide/me`, curated `/agents`, and owned `/studio/projects`. Project state comes from the existing Mongo dossier API. It shows the exact original request, specification/design review, tool progress, judges, citations, diffs and checkpoint status. Private preview launches use a one-use POST; credentials never appear in browser query strings. The webview cannot make network requests directly.

Native Chat, Sessions, Markdown rendering, attachments, model selection and diff UI remain from the MIT workbench. The bundled participant uses existing `/chat` history and `/ide/complete` tool round trips. GitHub Copilot's service participant/account setup is excluded from the shipped app; legitimate Git source-control integration and upstream attribution remain. This does not claim complete Copilot feature parity.

Normal conversation stays in normal chat. `/plan` creates a dossier; `/build` and `/fix` invoke project APIs; `/review` opens changes; `/checkpoint` restores the API's last-green state. Inline edit requires an owned project and human review. Local Tab uses only `/studio/tab`, with a 100ms deadline and no cloud-chat fallback.

Account/preferences controls are in the title bar. Style, Hindi/English/automatic language and curated persona settings persist through native configuration and are interpreted by the existing backend. **Explain Selected Terminal Output** opens a reviewable native chat draft containing only the bounded selected excerpt. It refuses credentials and does not execute terminal commands.

## Checks and boundaries

### Specs and workflows in Studio 0.3

Open a trusted local folder and choose **MrCodevaa → Specs & Workflows → +**. Pick a feature or bugfix, specify a short folder name, then choose how to draft it. **Create a local draft** works offline. **Generate with Codeva** sends the description to the authenticated, metered `POST /api/v1/coder/spec` endpoint. **Generate with steering** additionally sends the saved `.codeva/steering.md` guidance. That option appears only after you create the file.

Each specification has ordinary editable `requirements.md`, `design.md` and `tasks.md` files in `.codeva/specs/<name>/`. Expand Tasks to jump to a checklist entry. The check action updates the Markdown file. The chat action opens a draft with the task, saved requirements and design. The send icon on the spec prepares a `/plan` draft for the existing Codeva project pipeline. Review and submit it before using the existing project approval and build commands.

**Start or Open Task Project** creates an owned Codeva project for one task after you confirm sending that task and the saved requirements and design. **Continue First Unfinished Task** finds the first unchecked entry in the file. Both actions reopen the same linked project when available. The key uses the workspace folder, specification name and exact task title, so use unique titles and keep them stable. The active task row shows review or testing progress from the project stream. Check the local Markdown task only after verifying the result. Pending diffs and design or specification approvals remain separate steps.

The four built-in selection workflows prepare review, test design, refactoring and explanation drafts. [Create a selection workflow](kiro-workflows.md#create-a-selection-workflow) to save your own prompt for this workspace. **Review on save** starts off and offers a file-name-only review draft. The user chooses whether to attach code or send anything. **MCP servers** opens the workbench's native server manager. Account URLs now use application settings so a project cannot set them.

### Verification

```powershell
node --test editors/studio-client/*.test.cjs
node editors/verify.mjs
node scripts/ide/verify-installed-ide.mjs
node scripts/ide/verify-native-chat.mjs
node scripts/ide/verify-specs.mjs
```

The Windows distribution uses the release toolchain in `scripts/ide`. Install it with `npm ci --prefix scripts/ide` before running the checks below. The replay check expects the original package backup retained by the build in `artifacts/codeva-editor/runtime-*`. Choose the directory for the intended build when several exist.

```powershell
node --test scripts/package-ide.test.mjs scripts/ide/release-tools.test.mjs
node scripts/ide/runtime-inventory.mjs
npm audit --prefix artifacts/codeva-editor/runtime-audit --package-lock-only
npm audit --prefix scripts/ide
node scripts/ide/verify-runtime-patches.mjs artifacts/codeva-editor/runtime-9WYdiy
```

For an unsigned Windows Studio-only rebuild, `node scripts/ide/repackage-studio.mjs` requires a previously verified, unpacked Windows app and its matching installer and release manifest. It saves the previous installer and Studio source under the new Inno staging directory. Run `node editors/verify.mjs --packaged` to compare the generated app with canonical Studio sources without changing a shared upstream checkout.

Native checks launch the installed executable with an isolated signed-out profile and assert its release ID matches the current artifact. They exercise actual title-bar controls, preferences persistence, About/branding and the bundled account-required chat response. They do not certify production login or generated-project success.

Evidence and unfinished gates are recorded in `docs/installer-acceptance.md`, `docs/phase-6-9-acceptance.md` and `docs/mrcodevaa-workbench.md`. A blocked model/build stays blocked; fixture verdicts do not substitute for real acceptance.

See [Studio 0.3 evidence](studio-0.3.md) for the reference inventory, scope, Windows package checks and outstanding release work.
