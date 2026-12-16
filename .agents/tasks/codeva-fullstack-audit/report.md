# Codeva full-stack audit (read-only)

Repo: `D:\gptulternative\gptulternative`, branch `codex/codic-preview-foundation`, HEAD `3b71827`. Audit date: 2026-12-07 (production server clock).
Scope: `chrome-extension/`, `frontend/` chat, `desktop/` (confirmed by the user as the desktop chat), `backend/`.
No tracked or untracked project file was edited. Tests, builds and the local server ran in a temp copy (`%TEMP%\codeva-audit-sbx`) so screenshots and fixture files did not touch the repo. `git status --short` still shows the same 43 entries.

## Summary answer

The user's report is accurate. The client code is mostly real, and its mocked test suites pass, but almost nothing works end to end because the backend has no working model route for what the clients ask for.

- In production, only `codeva/abhimanyu` (Cloudflare Workers AI Llama 3.3 70B) answered. `auto`, `madhav`, `groq/llama-3.1-8b`, `gemini/gemini-2.5-flash`, `opencode/deepseek-v4-pro` (Madhav) and `codeva-ravan-v1` (Ravan) all returned `All providers are temporarily unavailable`. The extension uses exactly those failing ids for every AI feature, so every AI feature of the extension fails.
- Locally, no provider works at all. Every key in `backend/.env` is rejected (Groq 401, OpenRouter 401, APINEX 401, Hugging Face 402, Mistral 402, NVIDIA 410, Gemini 500) and Cloudflare is not configured.
- The backend at HEAD does not boot. `backend/src/routes/v1.routes.js:2` imports `uuid`, which commit `9fd646b` removed from `backend/package.json` and the lockfile. Production is running an older build: it still emits `Switching to emergency backup...`, a string that HEAD `3b71827` deleted. The next deploy of HEAD will take the API down.
- The reply format the user dislikes is mandated by the gateway system prompt (`gateway.js:24-26`: use emojis, always use headers, lists and bold, tables are mandatory). The "thinking" users see is not reasoning. It is a list of status strings (`Connected to the selected Codeva model.`) in a "Response activity" disclosure.
- The chat sends most real prompts to failing models. With the default model, a regex in `ChatPage.jsx:4343-4366` silently switches code-like prompts to Ravan and explain/compare prompts to Madhav, and both fail in production.

## Prioritized findings (most severe first)

| # | Severity | Finding | Evidence |
|---|---|---|---|
| 1 | Critical | No working model route for the extension or most chat models. Production: only `codeva/abhimanyu` answers. Locally: every configured provider key is rejected. Automatic failover is off by default (`LLM_AUTOMATIC_FAILOVER`, `LLM_PAID_FALLBACKS` unset), and `auto` needs an env-configured "browser provider" (`SEEK100_*` etc.) that is absent, so `auto` resolves to `codeva/unavailable`. | Probes in Q4. `gateway.js:375-376`, `gateway.js:498-510`, `browserProviders.js:14-21,56`. Production `/api/v1/models` lists only `madhav`, `council`, `brahma-v1`. |
| 2 | Critical | The backend at HEAD crashes on start: `Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'uuid' imported from ...\src\routes\v1.routes.js`. `uuid` was dropped from `backend/package.json` and `package-lock.json` in `9fd646b` (2026-11-17). Production is serving a pre-HEAD build, so production does not match the repo. | `v1.routes.js:2`. `git log -S '"uuid"'` shows `9fd646b`. `git log -S "emergency backup"` shows the string was removed in `3b71827`, but production still emits it. |
| 3 | High | The reply format is forced by the system prompt: "Use emojis naturally", "Always format your outputs using... lists, bullet points, headers, and bold", "you MUST use markdown tables". `/completions` also appends a CyberCoder install paragraph to every request. A real production reply to "what is cyber offensive" came back with a bold title, a setext `=====` underline, bullets, a table and an emoji. | `gateway.js:12-32` (lines 24-26), `completions.routes.js:103-108`. |
| 4 | High | No real reasoning channel. `thinking: true` only appends a system prompt asking the model to "reason step-by-step" inside the answer. Provider `reasoning_content` is dropped unless `wantMeta` is set, and only the new uncommitted `/coder` route sets it. No `<think>` parsing exists. The UI's "Response activity" shows `info` status strings. | `gateway.js:785-791,1175-1181`, `gateway.js:742-765`, `coder.routes.js:294`, `ResponseActivity.jsx:13-29`, `gateway.js:939`. |
| 5 | High | Client system messages are silently dropped. The frontend sends language, custom-instruction and voice-persona system messages with `_skip_inject: true`. Both routes rebuild `history` as `{role, content}`, which strips the flag, and `injectIdentity` then deletes every unflagged system message. Voice mode therefore still gets markdown, and "reply in Hindi" is ignored. | `ChatPage.jsx:4150-4185`, `chat.routes.js:487`, `completions.routes.js:184`, `gateway.js:650-680` (671-672). |
| 6 | High | The chat route never passes `plan` to the gateway, so every signed-in user is gated as `free`. Reasoning-tier personas (Madhav, Chanakya, Sahadeva Pro, Vayu, Dronacharya, Sanjaya, Narada, Varuna, Brahma and others) resolve to `codeva/unavailable`. The `team` plan the user sees in the top pill is not defined in `PLANS`, so it is treated as free, while the sidebar footer hardcodes "Free". | `chat.routes.js:580`, `plans.js:111-154`, `ChatPage.jsx:5296,5380`. |
| 7 | High | The default-model auto-router reroutes prompts to failing models. With Abhimanyu selected, code words plus more than 20 chars go to `codeva-ravan-v1`, and words like explain, compare or "what is the" plus more than 40 chars go to `opencode/deepseek-v4-pro`. Both failed in production. | `ChatPage.jsx:4343-4366`. Production probes in Q4. |
| 8 | High | The auth rate limit locks out sign-in. There are 20 requests per 15 minutes per IP across all of `/api/v1/auth/*`, including `/me`, `/sync` and `/session/refresh`. Verified locally: requests 1-20 returned 401, requests 21-22 returned 429, and `/auth/session/refresh` then returned 429. The extension calls `/auth/me` on every panel open and every token sync, and the website calls `/auth/me` and `/auth/sync`. | `server.js:132-136,160`. |
| 9 | High | Extension pipelines are fake or broken beyond the backend outage. The rewrite diff view is unreachable. The popup, offline queue, snippet handlers, meeting-notes handler and `grammar-engine.js` are dead code. YouTube, PDF and screenshot results are re-queued as user prompts. A citation failure produces the text "please sign in", which is then queued as a citation. Usage stats count words of AI output. Smart Compose is on by default and sends typed text. | Q1 table. |
| 10 | Medium | The frontend chat is a 5,904-line monolith (`ChatPage.jsx`, 276 KB, 603 kB built chunk) with five copies of a hand-rolled SSE loop and many UI flaws: forced smooth scroll on every token, the composer is disabled while streaming, there is no in-composer stop, the agent picker is stuck loading, Artifacts is always empty after a nav switch, composer menus are fake, images are sent as base64 text, error text enters model history, the footer shows the raw model id, and a full reload after every reply drops the thinking content. | Q2 bug list. |
| 11 | Medium | Security and trust risks: jailbreak-style system prompts ("NO FILTERING... NEVER refuse a technical prompt", "zero content filters"); anonymous `/completions` (`optionalAuth`, 500 requests per 15 minutes per IP); an image quota keyed on the raw `X-Forwarded-For` and `X-Timezone` headers, both client-controlled; auth tokens readable by content scripts on every site; an unused `notifications` permission; fabricated named testimonials seeded into the DB. | `gateway.js:36-65`, `server.js:140-157,263-323`, `images.routes.js:16-50`, `content.js:47-50`, `manifest.json:6-14`. |
| 12 | Medium | Parallel work overlaps the rebuild. Worktree branch `codic-deepai-upgrade` (17 commits ahead of HEAD, latest 2026-12-07) rewrites the extension: "Codic" rebrand, field engine, underlines, hover card, esbuild build, `/writing/check`. The uncommitted gateway, auth and codic changes in the main tree are byte-identical to that branch. | Q7. |

## Q1. Chrome extension: feature-by-feature status

### Platform facts

- **Manifest and loading.** MV3 with a module service worker, `side_panel`, two `commands` and `minimum_chrome_version: 116` (`manifest.json`). The extension loads unpacked in Chromium: the browser smoke test's "real MV3 extension load" check passed, and `tests/manifest.test.js` passed.
- **Permissions.** `activeTab`, `storage`, `contextMenus`, `sidePanel`, `notifications`, `clipboardWrite`, `tabs`. `notifications` has 0 uses in `src/` and can be dropped. Host permissions cover only the API host and the website, which is enough because all API calls go through the service worker (`background-api.js:53-66`).
- **Content scripts.** `src/lib/writing.js` and `src/content/content.js` run on `<all_urls>` at `document_idle`, top frame only (no `all_frames`), so editors inside iframes are not covered. The page UI is injected into `document.documentElement` without Shadow DOM, styled by a 27 KB global `content.css`.
- **Toolbar click.** It opens the side panel (`service-worker.js:275-285`). `src/popup/` is orphaned because the manifest `action` has no `default_popup`.
- **API base.** Hardcoded to production `https://cybercli-api.onrender.com/api/v1` (`config.js:6`). There is no local or dev switch.
- **Auth flow.** The website (`/auth/login?from=extension` → `/auth/extension`, `ExtensionConnectPage.jsx`) posts `CODEVA_EXTENSION_REQUEST_SYNC` / `CYBERCLI_AUTH_SYNC`. The content script on `cybermindcli.info` reads `sb-access-token` plus the Supabase refresh token from localStorage (`content.js:73-109`, polling every 4 s at `content.js:108`) and sends `AUTH_TOKEN`. The service worker checks the sender origin (`background-api.js:6-10`), validates the token with `GET /auth/me` (`service-worker.js:243-251`) and stores it in `chrome.storage.local`. Refresh uses `POST /auth/session/refresh` with serialized rotation (`session.js:12-41`).
- **Auth status.** Google PKCE through to the extension acknowledgement passed in `web-auth-smoke`. The signup verification step failed (see Q6). The lockout risk is finding 8. Content scripts read `authToken` directly (`content.js:47`, `content.js:188-191`), so tokens are exposed to every page's content-script context.

### Feature table

"Production result" comes from real anonymous calls on 2026-12-07 (see Q4). The writing endpoints need auth, so their status is inferred: they call `llmGateway.completeNonStream({ model: 'auto', task: 'writing' })` (`completions.routes.js:25,42`), and `auto` failed in production.

| Feature (where claimed) | Client code | Backend call | Endpoint exists | Production result | Status |
|---|---|---|---|---|---|
| Assistant streaming chat (README, FEATURES, side panel) | `sidepanel.js:175-226`, `config.js:89-137` | `POST /completions` stream, model from picker, default `auto` | yes | `auto` and `madhav` fail; `council` returns 403 for free users | Broken end to end (client is real) |
| Stop, retry, regenerate, copy, export, history search, delete with undo, drafts | `sidepanel.js` | none | n/a | local | Works |
| Page context and Summarize/Explain chips | `sidepanel.js:150-166`, `workspace.js:32-37`, `content.js:711-716` | `/completions` | yes | depends on chat | Partial: extraction works, answers fail |
| Model selection from `/models` | `sidepanel.js:75-89` | `GET /models` | yes, 200 | lists only Madhav and Council (Brahma is filtered as local-only); `codeva/abhimanyu`, the one working id, is not offered | Partial |
| Writing workspace proofread | `sidepanel.js:299-321` | `POST /completions/grammar` (auth, `auto`) | yes | `auto` unavailable → 502 → local rules only | Broken AI, honest local fallback |
| Six reviewed rewrites, apply, undo | `sidepanel.js:270-287` | `POST /completions/rewrite` (auth, `auto`) | yes | 502 | Broken |
| Dictionary, audience, formality, dialect, site pause | `options.js`, `sidepanel.js`, `writing.js` | goals sent inside grammar and rewrite bodies | yes | local | Works (local) |
| On-page grammar button and card | `content.js:252-382` | `/completions/grammar` through the broker | yes | 502 → "Limited check" | Partial |
| Inline highlights | `content.js:1484-1505` | n/a | n/a | contenteditable plus CSS Highlight API only; none in textarea or input | Partial |
| On-page rewrite preview | `content.js:488-504` | `/completions/rewrite` | yes | 502 | Broken |
| Selection toolbar: Explain, Improve, Shorten, Summarize, Translate | `content.js:566-643` | `POST /completions` non-stream, `groq/llama-3.1-8b` or `gemini/gemini-2.5-flash` (`content.js:24,632`) | yes | both models fail | Broken |
| Context-menu text actions: grammar, 4 rewrites, explain, summarize, translate, define, 3 code actions, meeting notes, summarize/ask page | `service-worker.js:37-100` | queued into the side-panel chat (`auto`) | yes | fail | Broken end to end |
| Rewrite with diff view | `service-worker.js:143-157,319-348`, `content.js:722-761,950-957` | `/completions` | yes | unreachable: content only sends `RUN_ACTION` with `action: 'custom'` (`content.js:1229,1340`) | Dead |
| Screenshot to AI analysis | `service-worker.js:91-96`, `content.js:1398-1451` | `/completions` with an `image_url` part, `gemini/gemini-2.5-flash` | yes | Gemini fails. The failure string is returned as `analysis`, passes `if (!response?.analysis)` (`service-worker.js:95`) and is queued as a prompt | Fake/broken |
| Citation APA/MLA | `content.js:1354-1392` | `/completions`, `groq/llama-3.1-8b` | yes | fails and returns "[Citation generation failed — please sign in]" (`content.js:1390`), which is then queued for review as if it were a citation | Fake/broken |
| Full-page capture | `service-worker.js:288-316`, `capture.js` | none | n/a | passed in the browser smoke test | Works |
| Smart Compose (Tab to accept) | `content.js:965-1080` | `/completions`, `groq/llama-3.1-8b` | yes | fails silently. On by default (`content.js:1175`), so typed text is sent | Broken |
| Slash prompts (`/blog` etc.) | `content.js:764-938` | none | n/a | inserts a template. Fires on any trailing `/word` in any field on any site (`content.js:931`) | Works, intrusive |
| `/agent` persona picker | `content.js:784-863` | `GET /agents` | yes | list loads, but `agentId` only applies to in-page `callAI`, never to side-panel chat | Partial |
| Team snippets | `content.js:1556-1600` | none | n/a | `GET/SAVE/DELETE_SNIPPET` have no sender. Only defaults are merged into the slash list. "Team" means `chrome.storage.sync` only | Stub |
| Gmail/LinkedIn Generate Reply | `content.js:1082-1160` | `/completions`, Gemini | yes | fails; DOM-selector dependent | Broken |
| YouTube summarizer | `content.js:1182-1285` | `/completions`, Gemini | yes | fails. On success the summary would be sent back as a user prompt via `RUN_ACTION`, and `sidePanel.open` without a user gesture fails silently | Broken/fake pipeline |
| PDF helper bar | `content.js:1290-1349` | `/completions`, Gemini | yes | content scripts do not run inside Chrome's PDF viewer, and `execCommand('selectAll')` cannot read it | Fake |
| Popup usage stats (prompts, words improved, errors fixed) | `popup.js:50-54`, `content.js:1454-1477` | none | n/a | popup not reachable. `wordsImproved` counts AI output words; `errorsFixed` never increments because the action is always `'prompt'` | Dead/fake |
| Offline queue | `config.js:154-177` | `/completions` | yes | never called | Dead |
| Local grammar engine (`grammar-engine.js`) | file exists | none | n/a | not imported anywhere | Dead |
| Theme system/light/dark, shortcuts Ctrl+Shift+S / Ctrl+Shift+G, badge | `theme.js`, `service-worker.js:204-213,257-271` | none | n/a | passed in smoke | Works |
| Sign-in, sign-out, session refresh | see above | `/auth/me`, `/auth/sync`, `/auth/session/refresh`, `/auth/health` | yes | `/auth/health` 200 `{ready:true}` in production | Works, with lockout risk |
| "Radox, optional Logfare, authenticated AntSeed" providers (README, progress.txt) | n/a | server providers | Radox defined but unconfigured. Logfare and AntSeed were removed from `browserProviders.js` in `3b71827`; only key prefixes remain in `keyPool.js:90-91` | n/a | Claim is false |

FEATURES.md marks most rows "Implemented". That is true for client code under mocked backends (`tests/browser-smoke.mjs` mocks every API response). No test exercises a live model.

## Q2. Frontend chat (`frontend/`)

### Component tree and locations

- **Route.** `/chat/:threadId?` → `ProtectedRoute` → lazy `ChatPage` (`App.jsx:71,261`).
- **File.** `src/pages/app/ChatPage.jsx` (5,904 lines) holds almost everything:
  - Constants: `MODELS` (40-45), `EXTRA_MODELS` (47-79), `QUICK_ACTIONS` (84), `NAV_ITEMS` (92-102), `chatSuggestions` chips Code/Learn/Strategize/Write/Life stuff (2025-2031).
  - Components: `BlinkCursor` (122), `SourceCards` (134), `CodeBlock` with sandbox Run → `POST /execute` (192), `MessageBubble` (284), `ModelSelector` (492, with the Effort and Thinking toggles at 545-585), `AgentSelector`, the "Agent" mode picker (699), `InputArea`, the composer (845-1300), `ThreadItem` (1305), `SettingsDialog` (1360), `HeroState` "Back at it, {name}" (2033-2050), `ProjectsView` (2055), `ArtifactsView` (2258), `CustomizeView` (2766), `Cowork*` (3039-3256), `SearchModal` (3257), `ComingSoonView` (3332), `ChatPage` (3381).
  - Sidebar: brand, New chat, nav (4941-4975), pinned and recent threads (5000-5050), account footer (5280-5300).
  - Top bar: "{plan} plan · Upgrade" pill (5375-5384), "Images: N left" pill (5398-5408).
  - Empty state: `HeroState`, `InputArea` and chips (5529-5590).
  - Message list: max width 48rem (5592-5622). Composer pinned at the bottom (5624+). Separate "Stop response" button (5626).
- **State.** Dozens of `useState` hooks inside `ChatPage`. Zustand stores exist for auth, projects, styles and settings. There is no chat or message store.
- **API client.** `src/lib/api.js` is axios with a Supabase token interceptor; a 401 triggers `signOut()` and a hard redirect to `/auth/login` (36-51). It also has SSE helpers `smartStream`, `streamChat` and `readSSEStream`, which `ChatPage` imports but does not use for sending. `src/lib/readSSE.js` is a correct, tested SSE reader, used only on the authenticated path.
- **Streaming paths in `handleSend`** (`4126-4745`), each with its own parser:
  - incognito (4188)
  - image generation through `POST /art/create` (4396)
  - guest (4443)
  - guest fallback after thread creation fails 3 times (4594)
  - authenticated `POST /chat/:id/messages` with `readSSE` (4655-4744)
  - Cowork (3952) is a sixth copy.
- **Markdown and code.** `react-markdown` with `remark-gfm`, `remark-math` and `rehype-katex` and custom element styles (319-385). Code goes through lazy `react-syntax-highlighter`; `pdf/docx/pptx` fences go to `DocumentArtifact`; every image goes to `ImageGeneratorWidget`.
- **Thinking display.** `ResponseActivity.jsx`: three dots plus "Thinking" / "Writing response" plus an elapsed-seconds counter while streaming, then a `<details>` "Response activity" containing `info` strings. A blinking bar cursor shows during streaming (`ChatPage.jsx:122-131`, 384).
- **Error handling.** Errors become the assistant message text (`Error: ...`) and a top `error` banner. There are no typed error states, no retry button and no rate-limit countdown except on the authenticated path (4690-4695).

### Concrete bugs and flaws

1. **Silent model rerouting** to models that fail (`4343-4366`). See finding 7.
2. **Language and custom instructions dropped.** System messages are built client-side (`4150-4185`) and the backend discards them (finding 5).
3. **Raw provider id in the footer.** The backend saves `chosenModel` (the provider model id) on the message (`chat.routes.js:613`). After the post-reply reload (`ChatPage.jsx:4729`), `MessageBubble` cannot find it in `MODELS` and prints it raw (393-397). This is the `...llama-3.3-70b-instruct-fp8-fast` footer in the screenshot.
4. **Reload after every reply.** `await loadMessages(currentId)` replaces client messages with DB rows. That causes a flicker, sets `loading`, can reset the model picker to `thread.model_id` (3903), and drops `thinkingContent`, suggestions and council data, which are not persisted.
5. **Scroll-jacking.** `scrollIntoView({behavior:'smooth'})` runs on every `messages` change, meaning every token (3853-3855). It ignores whether the user has scrolled up.
6. **Composer locked during streaming.** The textarea is `disabled={loading}` (1208). The send button becomes a spinner. Stop exists only for the authenticated path, as a separate button above the composer (5626). Incognito and guest streams cannot be stopped and pass no `AbortController`.
7. **Agent picker never loads.** The effect depends on `loading`, which it sets itself (716-731). The re-render cancels the in-flight request, the `then` and `finally` see `cancelled === true`, and `loading` stays `true` forever. This was established by code reading; no UI test covers it.
8. **Artifacts view is always empty from a chat.** Switching nav with an active thread calls `navigate('/chat'); setMessages([])` (4955-4958). `ArtifactsView` derives artifacts from `messages` (5680-5682, 2269+). Custom artifacts live only in memory (2260, 2348).
9. **Fake composer controls.** Skills, Connectors and Plugins only toggle local state that is never sent (1041-1125, state at 882-884). "Use style" items Explanatory, Formal and "Create & edit styles" have no handlers, plus a copied Claude notice "Styles are migrating to Skills, Starting May 20" (1129-1172). The `Ctrl+U` hint has no key handler (991). Search and Code/Cowork nav render `ComingSoonView` (5668-5672, 5704-5708).
10. **Attachments as text.** Images become `![name](data:...base64)` inside the prompt text (896-905, paste at 1186-1201), and files are inlined as code fences. They are not multimodal parts. The gateway's 24,000-character pruning (`gateway.js:682-709,853`) then drops history, or the provider rejects the size.
11. **Error text in model history.** Error strings are written into assistant `content` and re-sent as history on the next turn (4194, 4446, 4597, 4661).
12. **Duplicate stream parsers.** The guest parser swallows its own `throw` inside `catch {}` (4519-4526). `[DONE]` only breaks the inner `for` loop. The guest fallback ignores `info` and `error` events entirely (4630-4640).
13. **Slow failure.** Thread creation retries 3 times with 1.5 s and 3 s waits before falling back (4570-4590), delaying the first message on failure.
14. **Duplicate persona names.** Sahadeva appears for both Gemini Pro and Flash; Abhimanyu and Yudhishthira also appear twice (47-79). An unknown id falls back to Ravan in the picker (`MODELS[1]`, 511).
15. **Plan display inconsistent.** The top pill uses `/auth/me` plan ("Team plan"), while the sidebar footer hardcodes "Free" or "Guest" (5296). Two plan sources exist on the backend: the Mongo `User.plan` in `/auth/me` (`auth.routes.js:83`) and the Supabase `users.plan` in `requireAuth` (`auth.js:23-36`).
16. **Hooks lint gap.** `handleSend`'s dependency list omits `userLanguage`, so the closure goes stale (4745). The ESLint config does not enable `react-hooks/exhaustive-deps` (`eslint.config.js`).
17. **Suggestions delay the finish.** Follow-up suggestions are generated after the answer but before `[DONE]`, with up to a 5 s wait (`chat.routes.js:627-660`). The UI keeps the streaming indicator on during that time.
18. **Orphaned user turns.** The user message is saved before generation (`chat.routes.js:385-393`). On provider error the stream ends without an assistant message, leaving orphaned user turns in the thread.
19. **Bundle size.** The `ChatPage` chunk is 602.9 kB (173.5 kB gzip) and `index` is 603.7 kB. There are no tests for `ChatPage`.

## Q3. Desktop

- **Folder.** The desktop chat is `D:\gptulternative\gptulternative\desktop` (confirmed by the user). `codic/desktop` is a separate Codic coding workbench with its own React renderer (57 renderer files) and does not host this chat.
- **Shared code.** `desktop/` does not import or copy `frontend/`. Its main window loads the deployed website: `WEB_APP_URL = 'https://cybermindcli.info/chat'`, and in dev `http://localhost:5173` (`desktop/src/main/index.ts:116-118,309-310`). It runs in a frameless `BrowserWindow` with `backgroundColor: '#0A0A0F'` (284-306), a preload `electronAPI` bridge (`desktop/src/preload/index.ts:14-151`), and origin-checked IPC (`index.ts:120-132`).
- **Desktop-only pages.** Static `landing.html`, `login.html` and `kalikal-hunter.html` live in `desktop/src/renderer/`.
- **Desktop branches in the web app.** `ChatPage.jsx` has 19 `window.electronAPI` references: a nav filter (4941), hidden top-bar toggles (5419), a hidden warm-up banner (5505), drag-and-drop (4800+), and IPC shortcuts (3863-3878). There are also `DesktopTitleBar.jsx`, `DesktopUpdateNotification.jsx` and `useDesktop.js`.
- **What has to change for desktop to get the same upgrade:**
  1. Ship the new chat in `frontend/` and deploy it to `cybermindcli.info`. Desktop picks it up without a desktop release.
  2. Keep the `window.electronAPI` branches working: title-bar drag regions (`WebkitAppRegion`), shortcuts, drag-drop file reads, and auth handoff (`auth:complete`, `auth:set-session`).
  3. Restyle `landing.html` and `login.html` to the new design.
  4. Set the main window `backgroundColor` to the new theme to avoid a colour flash.
  5. Test with `npm run dev` in `desktop/` against `localhost:5173`.

## Q4. Backend

### Providers and models

- **Providers.** Static routes in `gateway.js:84-94` and `getClient` (513-563): APINEX, Gemini (OpenAI-compatible and the direct `@google/genai` SDK), OpenRouter, Groq, Mistral, OpenCode Zen, ApiFreeLLM, Cerebras, LLM7, Hugging Face router, Cloudflare Workers AI, NVIDIA, and Brahma (loopback-only local model). Env-configured "browser providers" (`browserProviders.js:23-37`): seek100, freemodel, unorouter, apinex, radox, aihubmix, llm7, opencode, gemini, openrouter, groq.
- **Display names to real models.** The frontend `MODELS` id maps through the backend `MODEL_MAP` (`gateway.js:96-310`). Later duplicate keys win.

| UI name | Frontend id | Real route |
|---|---|---|
| Abhimanyu (default) | `codeva/abhimanyu` | Cloudflare `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (`:307` overrides the Groq entry at `:147`) |
| Ravan | `codeva-ravan-v1` | OpenRouter `qwen/qwen-2.5-72b-instruct`, plus the RAVAN prompt |
| Madhav (web) | `opencode/deepseek-v4-pro` | OpenRouter `google/gemini-2.5-flash`, tier `reasoning` (blocked for free) |
| Madhav (extension, `/models`) | `madhav` | `llm7/deepseek-v3.1:671b-terminus` (`completions.routes.js:64`) → OpenRouter qwen-2.5-72b |
| Arjun | `groq/llama-3.1-8b` | Groq `llama-3.1-8b-instant` |
| Codeva | `huggingface/thecnical/cybermindcli` | HF `thecnical/cybermindcli` |
| Vyas | `opencode/deepseek-v4-flash` | OpenCode `deepseek-v4-flash-free` |
| Bheem | `apifreellm/gpt-4o` | OpenRouter `openai/gpt-4o-mini` |
| Chanakya | `huggingface/deepseek-ai/DeepSeek-R1-Distill-Llama-70B` | HF, reasoning tier |
| Nakul | `openrouter/gpt-4o-mini` | OpenRouter `openai/gpt-4o-mini` |

  Several ids carry misleading names. For example `llm7/claude-opus-4.8` and `apifreellm/claude-opus-4` route to Qwen 2.5 72B, and `llm7/claude-sonnet-4.5` routes to Gemini Flash (`gateway.js:215-232`).
- **Plan gating.** `resolveModelForPlan` (`gateway.js:477-511`). Free plans allow tiers `fast` and `balanced` (`plans.js:112-120`). When a requested model is not allowed, the fallback candidates are only configured, automatic browser providers. With none configured, the result is `codeva/unavailable`, which yields the error "No automatically enabled model is configured".
- **Configured providers, env var names only.** Keys are `<PREFIX>_API_KEY` and `<PREFIX>_API_KEY1..50` (`keyPool.js:41-62,70-91`). Prefixes: APINEX, SEEK100, FREEMODEL, UNOROUTER, AIHUBMIX, GROQ, GEMINI, OPENROUTER, CEREBRAS, MISTRAL, NVIDIA, BYTEZ, HUGGINGFACE, OPENCODE, APIFREELLM, CLOUDFLARE, LLM7, RADOX, LOGFARE, ANTSEED.
  - Other variables: `CLOUDFLARE_ACCOUNT_ID`; per-provider `<PREFIX>_MODEL`, `_TIER`, `_AUTOMATIC`, `_SUPPORTS_TOOLS`; `LLM_AUTOMATIC_FAILOVER`; `LLM_PAID_FALLBACKS`; `BRAHMA_API_KEY`, `BRAHMA_BASE_URL`.
  - Image generation reads only `CLOUDFLARE_API_KEY1` (`images.routes.js:55`), unlike the gateway key pool.
  - Local `backend/.env` sets: `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `NVIDIA_API_KEY`, `HUGGINGFACE_API_KEY`, `MISTRAL_API_KEY`, `APINEX_API_KEY`, plus `MONGODB_URI`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `REDIS_URL`, `JWT_SECRET`, `E2B_*`.
  - Local `backend/.env` does not set: any `CLOUDFLARE_*`, `SEEK100_*`, `*_MODEL`, `LLM_AUTOMATIC_FAILOVER`, `LLM_PAID_FALLBACKS`. `STRIPE_*` are present but empty.
- **Streaming protocol.** SSE `text/event-stream`. Each line is `data: {"type": ..., "content": ...}`. Types:
  - `token`
  - `info` (status text such as "Connected to the selected Codeva model.", `gateway.js:939`)
  - `error`
  - `heartbeat` (every 5 s before the first token, `streamLifetime.js:5-7`; in the chat route only after web search and deep research finish, `chat.routes.js:577`)
  - `council_responses`, `suggestions`
  - terminator `data: [DONE]`
  
  `/completions` still sends `[DONE]` after an `error` (`completions.routes.js:202-210`). The chat route ends without `[DONE]` on error (`chat.routes.js:594-597`). Groq and Cerebras tokens are delayed 6 ms each (`gateway.js:949-951`).
- **Reasoning tokens.** The gateway can extract `reasoning_content` / `reasoning` into `{type:'reasoning'}` events, but only with `wantMeta` (`gateway.js:742-765`). That code is uncommitted, and only the uncommitted `/coder` route uses it (`coder.routes.js:294`). Chat and completions never forward reasoning, and there is no `<think>` handling.
- **System prompts that shape replies.**
  - Identity and format prompt `CYBERCLI_SYSTEM_PROMPT` (`gateway.js:12-32`), prepended by `injectIdentity` (650-680).
  - Kali_Kal "unrestricted" prompt (36-54) and Ravan prompt (57-65).
  - CyberCoder install note (`completions.routes.js:103-108`).
  - Persona, custom-instruction, memory, project and style blocks (`chat.routes.js:395-438`).
  - Thinking prompt (`gateway.js:785-791`).
- **Auth.** `optionalAuth` runs globally (`server.js:163`). `requireAuth` runs again per route and verifies the Supabase JWT, an `sk-codeva-` / `sk_cyber_` API key (uncommitted change), a Mongo ban check and a Supabase plan lookup (`auth.js:59-133`).
- **Rate limits.**
  - Auth: 20 per 15 min per IP on `/auth` and `/api-keys` (finding 8).
  - Global: anonymous 500 per 15 min per IP. Signed-in users get `max(1000, requestsPerHour*10)` per 15 min (`server.js:139-157`), so the free plan's "50 requests per hour" is not enforced.
  - Writing: grammar and rewrite share 30 per minute per user (`completions.routes.js:12`).
  - Refresh: 20 per minute (`auth.routes.js:27-28`).
  - Agents: 300 per 5 min (`agents.routes.js:31-37`).
  - Kali_Kal: a daily cap (`chat.routes.js:350-361`).
- **Image quota.** 5 per day for free users or anonymous IPs. The identifier is the raw `x-forwarded-for` header, the day boundary comes from the `x-timezone` header (both spoofable), and the count is incremented even when only a Pollinations URL fallback is returned (`images.routes.js:15-50,83-125`). The UI reads `GET /images/usage` (`ChatPage.jsx:3422-3435`).

### Endpoints called by the clients

- **Frontend.** `/auth/me`, `/auth/sync`, `/chat` (CRUD), `/chat/:id/messages` (GET and POST stream), `/chat/:id/messages/sync`, `/chat/:id/fork`, `/chat/:id/messages/after/:mid`, `/completions`, `/art/create`, `/images/usage`, `/agents`, `/settings`, `/folders`, `/projects`, `/styles`, `/api-keys`, `/execute`, `/invite/accept`, `/stripe/checkout`, `/tts`, `/auth/delete-account`. All exist in the routers.
- **Extension.** `/models`, `/completions`, `/completions/grammar`, `/completions/rewrite`, `/agents`, `/auth/me`, `/auth/session/refresh`. All exist.
- **Mismatches and failures:**
  1. Every model id the extension hardcodes, plus `auto`, fails in production.
  2. `madhav` exists only in `/completions` (`completions.routes.js:64`), not in the chat route.
  3. Free users get 403 for `council` (`completions.routes.js:66-68`).
  4. Production runs a different code version from the repo.

### Real requests

All requests used the anonymous plan, so they were gated as free.

**Local server.** It ran from a temp copy using `node --env-file=backend/.env src/server.js`, with `PORT=3917`, `DOSSIER_WORKER_ENABLED=false`, and `MONGODB_URI` and `REDIS_URL` pointed at closed local ports so the shared DB and Redis were not touched. It needed a temp `uuid` shim outside the repo to boot. Without the shim it crashes (finding 2). Results for "what is cyber offensive":

| Model | Result (status logged by the server) |
|---|---|
| `codeva/abhimanyu` | error "Automatic provider failover is disabled" (Cloudflare 503: no key) |
| `auto` | error "No automatically enabled model is configured" |
| `groq/llama-3.1-8b` | Groq 401 |
| `madhav`, `codeva-ravan-v1` | OpenRouter 401 |
| `gemini/gemini-2.5-flash` | direct SDK 500 |
| `huggingface/meta-llama/Llama-3.3-70B-Instruct` | HF 402 |
| `mistral/codestral-latest` | 402 |
| `nvidia/qwen-2.5-coder-32b` | 410 |
| `apinex/free/gpt-6-luna`, `apinex/free/glm-5.3-flash` | 401 |
| `opencode/deepseek-v4-pro`, Chanakya R1 | info "⚡ Routing to the best available model for your plan..." then error `codeva/unavailable` |

**Production** (`https://cybercli-api.onrender.com`, 9 small anonymous requests). `/health` 200 (Node v26.13.1); `/api/v1/models` 200 (madhav, council, brahma-v1); `/api/v1/auth/health` 200 `{ready:true}`.

| Model | Result |
|---|---|
| `codeva/abhimanyu` | 200, 156 tokens, first token after 2.28 s, total 8.5 s. Content starts with `**Cyber Offensive: An Overview**` + `=====`, then bullets, a table and 1 emoji. One `info` event: "Connected to the selected Codeva model." |
| `auto`, `groq/llama-3.1-8b`, `madhav`, `gemini/gemini-2.5-flash`, `opencode/deepseek-v4-pro`, `codeva-ravan-v1` | "Switching providers..." ×3-4, "Switching to emergency backup...", then "All providers are temporarily unavailable." |

## Q5. Gap analysis

### Chat vs claude.ai

Exact pixel values must be measured on the live site during design; this audit could not view claude.ai.

- **Layout.** Claude has a narrow, quiet sidebar (New chat, Chats, Projects, Artifacts, Recents, account), an assistant column with no avatar and no bubble at full column width, and a user message in a soft bubble. Codeva adds non-Claude nav items (Kali_Kal, Voice, API Keys, Customize, Anonymous Chat), an assistant avatar image, and caps assistant width at 75% (`ChatPage.jsx:289-301`). The top bar is a centered plan pill plus an images pill and extra toggle buttons in web mode (5373-5440).
- **Theme and typography.**
  - Default dark is a bluish near-black (`--bg-primary #0A0A0F`, `tailwind.config.js:103-118`) with ad-hoc greys hardcoded in `ChatPage` (`#2a2a2a`, `#2C2C2C`, `#3E3E3E`, `#f3f2eb`).
  - Two extra full themes override with `!important` neon colours (`index.css:531-590`).
  - Body text is Inter. The hero uses `.font-serif`, which `index.css:54` redefines as Cormorant Garamond while Tailwind declares Instrument Serif (`tailwind.config.js:41`).
  - Claude uses warm greys, a serif greeting and serif-styled assistant prose with a sans UI. The accent `#D97757` already matches Claude's clay colour.
- **Composer.** Claude puts the textarea on its own row with a tool row beneath it (`+`, tools, model picker right, send) and keeps it editable during streaming, with stop in the send position. Codeva puts everything on one row (`+`, textarea, book "Deep Research", model picker, "🎭 Agent", mic, waveform, send) (962-1300), disables the textarea while loading, and shows a spinner in place of send.
- **Message rendering.** Prose spacing is set ad hoc (`p mb-4`, `h2 text-lg`, `prose-custom` in `index.css:358-380`). The blink cursor is a framer-motion bar. There is no per-message action row like Claude's (copy, retry, thumbs, edit on the user turn, version switcher). The footer shows the raw model id.
- **Thinking indicator and animation.** There is no Claude-style animated mark or "thinking" shimmer, and no collapsible "Thinking" block with a chevron, live-streamed reasoning, a summary and a duration. Codeva shows dots, a seconds counter and a "Response activity" `<details>` holding status strings (`ResponseActivity.jsx`). The backend has no reasoning channel to feed a real block (finding 4).
- **Artifacts.** Claude opens artifacts in a side panel next to the chat, with preview/code tabs and versions. Codeva has a separate Artifacts nav view that scrapes code blocks from the current messages and is empty after navigation (bug 8). Documents render inline (`DocumentArtifact.jsx`).
- **Streaming feel.** The forced smooth scroll, the 6 ms per-token delay on Groq, the reload at the end, up to 5 s of extra spinner for suggestions, and status strings shown as "thinking" all make the stream feel wrong. There is no markdown-safe incremental rendering: `ReactMarkdown` re-parses the whole message on every token.
- **Reply format and quality.** Claude favours prose-first answers with headers only when needed and no gratuitous emojis or tables. Codeva's system prompt requires the opposite (`gateway.js:24-26`). The model mix is mostly Llama 3.3 70B, Qwen 2.5 and Gemini Flash routes, and most of them are down.
- **Affected files.** `frontend/src/pages/app/ChatPage.jsx`, `frontend/src/components/chat/ResponseActivity.jsx`, `frontend/src/index.css`, `frontend/tailwind.config.js`, `frontend/src/lib/api.js`, `frontend/src/lib/readSSE.js`, `backend/src/services/llm/gateway.js`, `backend/src/routes/chat.routes.js`, `backend/src/routes/completions.routes.js`.

### Extension vs Grammarly

- **Underlines.** Grammarly underlines inline in textareas, inputs, contenteditable fields and many editors (including iframes and Google Docs), with a hover card per underline. Codeva underlines only contenteditable fields with the CSS Highlight API (`content.js:1484-1505`). It has no hover card per underline, only a floating button that opens a list card (`content.js:384-485`), and no iframes (`manifest.json` has no `all_frames`).
- **Assistant features.** Codeva shows a tone label but no tone detector with explanations, no clarity or engagement score, no full-sentence rewrite suggestions inline, no "Improve it" in place, no generative compose panel attached to the field, and no per-domain style guide.
- **Proofreading engine.** The AI engine is one JSON prompt to `auto`, which is currently unavailable, plus limited local regex rules (`writing.js`). There is no fast and deep two-tier check with streaming of partial suggestions.
- **UI isolation.** The page UI is not in a Shadow DOM, so host CSS can break it.
- **Coding help.** There is no code-aware mode on GitHub or Stack Overflow beyond context-menu prompts that route to the failing chat.
- **Affected files.** `chrome-extension/src/content/content.js`, `src/lib/writing.js`, `src/styles/content.css`, `src/background/service-worker.js`, `src/lib/config.js`, `src/sidepanel/*`, `manifest.json`; backend `completions.routes.js`, `services/writing/grammar.js`, `gateway.js`. The worktree branch already contains a field-engine rewrite (Q7).

## Q6. Test and build health

| Area | Command (where run) | Result |
|---|---|---|
| Extension unit | `npm test` in `chrome-extension/` | Pass, 26/26 |
| Extension browser smoke | `node tests/browser-smoke.mjs` (temp copy so screenshots went to temp; Playwright from `backend/node_modules`) | Pass, 24 checks, all API responses mocked |
| Extension web-auth smoke | `node tests/web-auth-smoke.mjs` (temp copy, against a temp `vite build`) | Fail, 2/2 runs, at `web-auth-smoke.mjs:98`: verify-email page body lacks the signup email. Google PKCE, provisioning and extension ACK steps before it passed. Root cause not confirmed: `VerifyEmailPage.jsx:15-16,61` expects `location.state.email` |
| Backend unit | `npm test` (temp copy without `.env`) | 175 pass, then 3 files failed only because the temp copy lacked sibling `shared/` and `editors/studio-client/`. After adding them, those 3 files passed 19/19. Total 194 pass, 0 fail |
| Backend chat relay | `npm run test:chat` (temp copy) | Pass, 15/15 |
| Backend start | `node src/server.js` (temp copy, real node_modules) | Fail: `ERR_MODULE_NOT_FOUND 'uuid'`. Confirmed in the real folder with `import('uuid')` → `ERR_MODULE_NOT_FOUND` |
| Frontend unit | `npx vitest run` in `frontend/` | Pass, 20 files, 282 tests. None cover `ChatPage` |
| Frontend build | `npx vite build --outDir %TEMP%\...` | Pass. Warnings: chunks larger than 500 kB (`ChatPage` 602.9 kB, `index` 603.7 kB) |
| Frontend lint | `npm run lint` | Pass (minimal rule set) |
| Desktop | `npx tsc --noEmit` and `npx electron-vite build` (temp copy) | Pass |

The green suites mock the network, so they do not detect findings 1, 2, 5, 6 and 7.

## Q7. Risks and overlap with uncommitted work

**Uncommitted files and their overlap with Q1-Q4.**

- **Overlaps Q4 directly:**
  - `backend/src/services/llm/gateway.js`: `createChatStream`, `streamMetaEvents` (reasoning and usage), `reasoningEffortParams`, `listModelRoutes`, `getProviderClient`. This is the only reasoning plumbing, so the rebuild should build on it rather than overwrite it.
  - `backend/src/server.js`: mounts `/api/v1/coder`.
  - `backend/src/middleware/auth.js`: `sk-codeva-` API key prefix.
  - Untracked `backend/src/routes/coder.routes.js` and `backend/src/services/coder/*`: an OpenAI-Responses-style SSE with reasoning events and heartbeats.
  - Untracked `backend/src/services/llm/gatewayStream.test.js`, `backend/src/middleware/auth.api-key.test.js`, `backend/scripts/` (provider matrix) and `backend/docs/`.
  - `backend/.env.example` and `backend/package.json` (adds the `provider-matrix` script).
- **Overlaps Q4 only as shared backend:** `backend/src/routes/codic.routes.js`.
- **No overlap with Q1-Q3:** `codic/desktop/*` modified and untracked files (a different app from `desktop/`), deleted `scratch/*`, the modified `cybercoder` submodule, `.agents/`, `docs/codex-re/`.

**Worktree `.worktrees/codic-upgrade`** (branch `codic-deepai-upgrade`, `f3bb602`, 17 commits ahead of HEAD, merge-base = HEAD, clean).

- `gateway.js`, `auth.js`, `codic.routes.js` and `.env.example` in the main tree are byte-identical to the branch. `server.js` and `coder.routes.js` differ.
- The branch adds `backend/src/routes/writing.routes.js` (`POST /writing/check`, `model: 'auto', task: 'writing'`) and `services/billing/credits.js`.
- It changes 24 `chrome-extension/` files, including:
  - a rebrand to "Codic" in `manifest.json`
  - a second content script `dist/field-engine.js` with `all_frames`
  - an esbuild `build.mjs`
  - `field-engine`, `overlay`, `card`, `checker`, `sentences` and `handoff`
- It does not touch `frontend/` or `desktop/`.
- The extension rebuild must decide whether to adopt, merge or supersede this branch before starting, or the two lines of work will conflict.

**Other risks.**

- Production is not built from HEAD. Deploying HEAD without restoring `uuid` breaks the API.
- Fixing provider keys and failover is an operations task: the keys are dead, and failover flags change billing exposure.
- The rebrand conflict: Codeva in this tree versus Codic in the branch.
- The safety posture of the Kali_Kal and Ravan prompts.

## Conclusions and recommendations

These are recommendations only; nothing was implemented. Order follows dependency.

1. **Make the backend bootable and honest.**
   - Restore `uuid` in `backend/package.json`, or replace the import with `crypto.randomUUID`.
   - Redeploy so production matches the repo.
   - Add a boot smoke test, for example importing `server.js` in CI.
2. **Restore at least one reliable model route per tier and define `auto`.**
   - Renew or replace the dead keys; this is the owner's call.
   - Configure one free automatic provider, or make `auto` map to `codeva/abhimanyu` when nothing else is configured.
   - Pass `plan` in `chat.routes.js:580`.
   - Add `team` to `PLANS`, or map it to a defined plan.
   - Add a provider health matrix (the uncommitted `provider-matrix` script) to release checks.
3. **Fix the message contract.**
   - Preserve client-supplied, server-validated system intents (language, voice style) instead of stripping `_skip_inject`. Better: send them as structured fields, not raw system text.
   - Remove the forced emoji, table and header rules and the CyberCoder note.
   - Write a Claude-like style prompt: prose-first, headings only when useful.
4. **Add a reasoning channel end to end.**
   - Use `wantMeta` and `streamMetaEvents` in the chat and completions routes.
   - Parse `<think>` blocks from R1 and QwQ-style models.
   - Emit `type: 'reasoning'` SSE events; persist reasoning and duration on `Message`.
   - Stop sending status strings as "thinking".
5. **Rebuild the chat UI as components, not one file.**
   - Write one SSE client based on `lib/readSSE.js` and a chat store.
   - Build Claude-style sidebar, composer, message list and collapsible Thinking block.
   - Use near-bottom auto-scroll, keep the composer editable during streaming with stop in place of send, render the model display name, and drop the reload-after-send.
   - Send real multimodal attachments.
   - Remove the regex auto-router, or make it visible and limited to working models.
   - Delete or wire the fake menus.
   - Keep the `window.electronAPI` branches so desktop inherits the upgrade.
6. **Extension.**
   - Decide on the `codic-deepai-upgrade` branch first.
   - Route every AI action through server-defined task aliases (writing, explain, compose) instead of hardcoded provider ids.
   - Remove the dead paths: popup, offline queue, diff-view relay, PDF bar, fake stats.
   - Stop re-queuing AI output as prompts.
   - Move the page UI into Shadow DOM.
   - Keep tokens out of content-script storage.
   - Drop `notifications`.
   - Make Smart Compose opt-in.
7. **Security clean-up.**
   - Relax the auth limiter for `/auth/me` and `/auth/session/refresh`, or key it per user.
   - Key the image quota on `req.ip` or user and the server date.
   - Review the Kali_Kal and Ravan prompts.
   - Remove the seeded fabricated testimonials.
   - Require auth, or tighter limits, for anonymous `/completions`.

## Appendix: commands and method

- Repo inspection: `git -C ... status/diff/log/show/worktree list`. `git log -S` traced `uuid` and "emergency backup". Branch files were compared byte-for-byte with `git show codic-deepai-upgrade:<path>`.
- Env inspection printed variable names with SET/EMPTY only. No value was printed or copied. The local server read `backend/.env` in place through `node --env-file`.
- Temp sandbox: `%TEMP%\codeva-audit-sbx`, holding copies of `backend` (without `.env`), `desktop`, `chrome-extension`, `shared`, `editors/studio-client`, plus junctions to the real `node_modules`, read-only use. It was removed after use, with junctions unlinked first via `rmdir`. One empty `backend` folder remained, locked by a finished background shell. The real `node_modules` folders were verified intact.
- Local server: started in the background on port 3917 and stopped with `Stop-Process`; the port was confirmed closed.
- Production calls: 3 GETs and 9 anonymous POSTs to `/api/v1/completions` with one-line prompts.
