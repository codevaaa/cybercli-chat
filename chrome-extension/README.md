# Codic browser workspace — 1.8.0

A Manifest V3 Chrome extension connected to the same Codic API as the web, desktop, and CyberCoder clients. Run `npm ci` and `npm run build` before loading this source folder. The release ZIP is ready to extract and load.

## Working core

Select a specialist from the server’s agent catalog. In Assistant, **Add sources** captures up to four pages, selections or UTF-8 files for your next message. Pick **Compare sources** for a comparison prompt or **Review code** for a focused review with tests.

When a browser action creates a chat prompt, choose **Review browser action** in the originating window. Check the destination conversation, edit the message and inspect any attached page before choosing **Send to chat** or **Dismiss**. The composer keeps its existing draft and sources. Actions are available for five minutes. Choosing direct tools such as screenshot analysis or citation generation still starts the requested AI operation immediately. The review step covers the follow-up chat message.

To compare pages, choose **Open tabs** and filter by title or website. Codic lists loaded, regular web tabs in this window using local tab information. Choose **Open & attach** for each page. This switches to that tab and reads a snapshot after verifying its address. Expand a preview to inspect it, or remove it before sharing. **Done** returns to your draft. Edit the question and press **Send** to share your selected sources.

An answer can cite pages with numbered markers like `[1]`. Select a marker or expand **Attached sources** to revisit a page. Codic builds these links from the attached pages and includes the source list in copied answers and exported conversations. The model chooses which claims to cite, so check important claims against the originals. File references stay as plain labels. Links omit query parameters and fragments, which can affect pages that rely on them.

- **Assistant:** streaming chat, stop, retry/regenerate, escaped Markdown, copy, account-scoped local conversations, draft recovery, search, delete with undo, and Markdown export.
- **Page assistance** lets you attach a snapshot or choose **Summarize page** in Assistant to preview a suggested request. The request includes the page title, URL without credentials, query or fragment, and up to 15,000 characters of readable text. Standard writing fields are excluded. Files must fit 256 KB and 15,000 characters. Separate context-menu actions such as **Summarize this page** invoke the assistant directly.
- **Find on page** searches the current tab’s rendered text locally and scrolls to the highlighted phrase. Select a quote in an answer first, or type your own phrase. Use Previous and Next to compare matches. Search covers the top-level document with a limit of 200,000 characters, 12,000 text nodes and 100 results. Canvas text, closed shadow trees, forms and embedded documents are excluded.
- **Preview insertion** lets you use an answer or draft in a focused plain-text field on the current page. Check the site and proposed text, then confirm to insert at the cursor or replace the selected text. The preview expires after one minute, or earlier when the field or page changes. Codic never clicks a submit button. Websites may autosave edits.
- **Writing workspace:** check up to 6,000 characters, filter correctness/clarity suggestions, apply just the visible fixes, and undo or redo up to ten changes. Highlight a passage to rewrite just that section. Ten rewrite styles include direct, diplomatic, empathetic and proofread. Toggle Show changes to compare before applying. Measured word/sentence counts and reading time update as you type.
- **Writing insights** updates locally as you type. Set a word limit from 1 to 3,000, see the number of words remaining and select the longest sentence. The sentence-length guide uses 20 words for leadership and casual audiences, 25 for general readers and 30 for experts and academic writing. These are adjustable through the Audience setting and are editorial heuristics. English phrase cues identify wordiness and possible tone. Choose a guided AI preview to send only the named sentence with your preferences for review. Apply or discard in the usual rewrite preview.
- **Writing preferences:** personal dictionary (up to 200 terms), audience/formality goals, American/British/detected spelling, and per-website pauses. Dictionary and website preferences stay on this device.
- **On-page writing** lets you hover over an underline or choose **Review suggestions** from the badge. Move between occurrences with **Previous** and **Next**. Dismiss one occurrence, restore dismissed suggestions or fix all visible suggestions in one step. Offline rules remain available before you enable cloud checks. Plain fields keep up to ten consecutive Codic edits in memory for undo and redo. Manual edits and changes to the account or settings end this history.
- **Inline rewrites** work in standard text inputs and textareas with cloud checks enabled. Select text and press **Alt+Shift+W**, or open the badge. Choose **Rewrite selection** to send the passage with your writing preferences. With no selection, **Rewrite field** covers the whole field. Choose a style to request a preview for 2–6,000 characters. Compare the changes or read the final text, then choose **Apply rewrite** or **Cancel**. Editing the field or closing the review discards late results. Automatic sentence checks independently send nearby sentence context to `/writing/check` while enabled.
- **Appearance:** system theme by default, with persistent light/dark overrides. Settings and content surfaces follow the same preference.
- **Account:** Google/email/signup/magic-link flows preserve extension context. The website provisions the verified account before handing it off; the extension validates it and acknowledges success. Background refresh rotates credentials with race protection. Temporary service outages keep saved credentials; rejected sessions require sign-in again.
- **Brand:** shared Codic vector mark with matching 16–512px icons and themed settings.
- **Capture:** bounded full-page screenshot capture with a session-only preview and PNG download. Keep the source tab selected during capture. Sticky headers and dynamic page layout can still appear in captures.

Model choices come from `/api/v1/models`, with automatic routing available if the catalog is unavailable. Catalog names are server-side product aliases; the gateway resolves providers and applies account plans. A product name does not guarantee a particular upstream model or quality level.

## Install locally

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select this `chrome-extension` folder, or extract the release ZIP and select its folder.
3. After updating, click **Reload** on the extension and reload existing webpages so their content scripts update.
4. Click Codic’s toolbar icon and choose **Sign in**. Finish Google or email sign-in on the website. The connection page confirms when the extension acknowledges the session. Reload an already-open website tab after upgrading the extension.
5. Use **Assistant**, **Writing**, and **History**. The header theme button cycles System → Light → Dark; Settings offers a direct choice.

Press **Alt+Shift+W** in a supported writing field to open an on-page review. Move between controls with Tab or the arrow keys. Press Enter to choose and Escape to return to the field. **Ctrl+Shift+S** opens the side panel and **Ctrl+Shift+G** checks the active writing field. On macOS, use Command in place of Ctrl. Chrome may reserve a shortcut. Customize the two Chrome commands at `chrome://extensions/shortcuts`.

## Backend and rollout

Production API: `https://cybercli-api.onrender.com/api/v1`.
Website: `https://cybermindcli.info` (also supports the `www` origin).

Radox, optional manual-only Logfare and an authenticated AntSeed gateway are supported by the server alongside APINEX. Keys/configuration are deferred by the owner. Logfare is excluded from automatic writing and fallback. See `docs/browser-workspace-1.6-2026-11-04.md` in the repository for exact environment settings and provider documentation.

Deploy the matching backend and frontend with this package. New endpoints include public `/auth/health`, authenticated `/auth/sync`, rate-limited `/auth/session/refresh`, and authenticated `/completions/rewrite`. Authentication availability checks prevent navigation to an unavailable project. The existing Supabase project must be active and its redirect allowlist must include the website callback; code cannot restore a paused/deleted provider project.

Grammar and rewrite share a limit of 30 requests per minute per account per backend process. They return HTTP 400 for invalid input, 401 for missing/invalid auth, 429 for excess requests, and 502 when valid output is unavailable. Provider outages during session verification/refresh return 503. The main API limiter also applies. Invalid proofreading JSON is an error, rather than an “all clear”.

## Privacy and storage

- Chat/page requests and writing text are processed through Codic’s API and its configured AI providers.
- Model choices are saved per account. A warning appears when a selected provider logs traffic for research, including after reopening the panel. Older shared model preferences are ignored.
- Pending browser actions use session storage and are scoped to the originating account and browser window. Expired actions cannot be sent and are removed when the queue next changes. Sign-out clears the queue.
- **Generate Reply** uses visible messages near a supported Gmail or LinkedIn reply box. Review the proposed reply before inserting it above the draft. If you edit the draft, generate a fresh reply or copy the text instead.
- Automatic AI writing requires cloud consent through the badge or Settings. Smart Compose also requires a separate opt-in. Disable cloud checks at any time to keep automatic checking local. Password, payment and recognizable credential fields are excluded heuristically. Pause assistance on sensitive sites.
- The on-page checker skips masked fields, forms containing a password input and regions marked `data-private`, `data-sensitive` or `data-codic-ignore`. These checks cannot detect every private field. Turning off cloud checks prevents new checks and discards pending results. A provider may already have received an in-flight request.
- Snapshots in the source picker stay in the panel until sent, removed or cleared. Saved history keeps reference titles and sanitized web links. Codic excludes the original snapshots from saved conversations and future prompts. An answer, a manually pasted prompt or a context-menu selection may still quote private data and be saved. Clear previous versions’ saved history in Settings to remove any older snapshots.
- Conversations and drafts are saved in `chrome.storage.local`, separately by account. They are browser-local, not synchronized to the web app’s MongoDB chat history. Settings can clear the current account’s history.
- Full-page captures live in `chrome.storage.session` until the browser session ends. Capture pages are not web-accessible resources.
- No provider API keys are bundled. Account access and refresh tokens are stored in extension-local storage and validated/refreshed by the backend. They are excluded from connection-page URLs and acknowledgements. Sign-out removes both credentials.

## Compatibility limits

Chrome internal pages, the Chrome Web Store, and some built-in PDF/canvas editors cannot be read or edited by ordinary content scripts. Textareas, text inputs, and standard contenteditable fields are the tested baseline. Specialized editors may need site-specific adapters. Formatting is preserved for grammar replacements outside the changed range; a rewrite intentionally replaces the selected range with plain text.

Slash prompts, Gmail/LinkedIn replies, YouTube captions, PDF overlays, citations and snippets depend on site-specific DOM structure and caption access. These integrations, exhaustive language coverage and full commercial product parity remain unverified. The side panel is the sole toolbar entry point.

## Validation

From this folder:

```powershell
npm test
npm run test:browser
npm run test:writing
# First run `npm run build` in ../frontend, then:
npm run test:auth
```

The browser suites use Playwright installed with `backend` and its Chromium runtime. They load the unpacked extension, mock external responses, and check article/editor behavior plus the built React website’s Google PKCE callback, provisioning, signup verification/resend, outage handling, and extension acknowledgement. Build the website with Supabase configuration for the authentication test. The writing suite uses the Express writing routes on loopback with simulated identity, credits and model responses. These tests do not spend production provider quota or certify real Google account consent or live authenticated model output. Screenshots are saved under `dist/screenshots`. Override the extension directory with `CODIC_EXTENSION_DIR` and the React build directory with `CODIC_FRONTEND_DIST` to test an extracted release. `npm run icons` regenerates both desktop and browser assets.

From the backend folder:

```powershell
npm test
node --experimental-test-module-mocks --experimental-test-coverage --test-coverage-include=src/services/writing/grammar.js --test src/routes/completions.extension.test.js
```

## Build

Run `npm run build` before loading the unpacked extension. It bundles the two content scripts into `dist/field-engine.js` and `dist/content.js` (git-ignored). `npm test` builds first. `npm run package` also uses Python 3 to create a deterministic ZIP and SHA-256 checksum under `release/`. It includes only runtime files.
