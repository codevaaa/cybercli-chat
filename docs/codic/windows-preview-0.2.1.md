# Codic 0.2.1 Windows preview

The active project is `.worktrees/codic-upgrade`. Opening `Codic.code-workspace` in the main checkout shows the current desktop, API, site, extension, Studio and notes together. The older checkout has local changes and remains intact.

## Try the build

Open [the local gallery](../../codic/desktop/release/preview/index.html) for 62 desktop, 7 website and 8 extension captures. The screenshots use demo data. [The Windows installer](../../codic/desktop/release/Codic%20Setup%200.2.1.exe) is an unsigned preview. Its SHA-256 is `0c17b9042cf5a8574c9cc9ec70b8a3292f7f2896749f7f7e223ed2f64efb2d47`.

1. Start the sign-in flow from Codic. Continue with your Codeva account on the website. The browser should offer to open Codic. If the protocol handler is unavailable, copy the temporary sign-in link from the website and use **Paste sign-in link** in the same app. A compatible deployed backend and website are required.
2. In **Settings → Providers → Add provider**, choose Custom API Endpoint or a preset. Choose a name and a unique ID. Enter the versioned base URL for your Chat Completions service. Use HTTPS for a remote service. For a local Ollama server the usual address is `http://127.0.0.1:11434/v1`.
3. Supply the service key only if required. Leave Models blank to discover models through `/models`. If your service does not list models, supply its IDs manually. For example, `model-a, model-b=1000000` sets the second context window to one million tokens and defaults the first to 128,000. Use the limits your service supports. Test connection checks the model list. Sending a message checks chat support.
4. Choose the model in the composer. The selected service receives your conversation, selected files, attachments and tool results. The key is encrypted on the device. Manage direct usage and billing with that service. The website tracks requests through Codeva.
5. In **Settings → Skills**, import or refresh local guides. This machine has 31 imported copies and 12 built-in guides. Use `/skill:` to choose a guide. Try `/skill:map-project Trace this project's settings flow`. Local skill scripts and external tooling are separate dependencies.
6. Set **Parallel helpers** up to eight. Try `/swarm Review the settings flow` to ask the coordinator for parallel reports. Helpers use read-only tools and can incur separate model charges.
7. In the account menu, choose **Show pet** or open **Settings → Mini & Pets**. In a browser tab, use split view to prepare a screenshot or a page comment for a chat. Check the draft before sending.

## Checks on 12 December 2026

| Area | Local evidence |
| --- | --- |
| Windows desktop | TypeScript passed, 316 unit tests and 45 packaged Electron checks passed. The latter include route renders, a scratch project, approvals, a selected skill sent to a local test endpoint and a completed tool call. |
| Focused coverage | Provider registry, transport, model parser, sign-in, skill import and update feed measured 99.15% lines and 87.41% branches. This measurement covers only those six modules. |
| API | 85 targeted tests and 4 integration checks passed. The clean-install smoke test loaded the 152-file deployment package. |
| Site | 302 tests passed. The production build succeeded with bundle-size warnings. Six interactive examples fit five widths from 320 through 1360 pixels. A separate account check verified usage, devices and profile visibility against a temporary database. |
| Extension | Version 1.8.0 passed 55 unit checks, the writing stack and Chromium checks for sign-in and field editing. |
| Studio | Version 0.3.1 passed 28 tests. See [the editor report](../../editors/studio-0.3.md). |

## Release boundaries

No public deployment, installer replacement or live paid model call was performed. OAuth services and model responses were simulated. Third-party subscription login and ACP registry agents are outside this preview. Production auto-install requires a signed Windows build, publisher verification and a published matching manifest. The unsigned preview can check for releases and direct users to manual installation.

See [the evidence ledger](rea-evidence.md) for repeatable Windows checks. From the frontend directory run `node scripts/verify-codic-tour.mjs` after building the site and `node scripts/verify-codic-account.mjs` with the local backend dependencies installed.
