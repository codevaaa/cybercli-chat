# Extension feature verification — 1.8.0

This file describes source and test evidence, not a production deployment certificate.

| Workflow | State | Evidence / limitation |
| --- | --- | --- |
| Assistant streaming, stop, retry, copy | Implemented | Stream unit tests cover UTF-8 splits, error events, disconnects and cancellation. Chromium checks rendered responses. |
| Saved history and drafts | Implemented | Browser reload restores the conversation; local account partitioning is unit tested. History is not web-chat sync. |
| Source snapshots | Implemented | Chromium verifies page + file submission, persona routing and omission of previous page content on subsequent requests. Unit tests check URL sanitization, selection text, UTF-8 handling and limits. |
| Multi-tab comparisons | Implemented | Chromium checks two explicit tab selections, refusal after navigation, removal, reattachment, preview with no automatic submission, and a single combined request after Send. The picker lists loaded regular web tabs in this window. |
| Numbered citations | Implemented | Chromium checks restored citation links, replacement of model-provided numbered destinations, plain text for unmatched numbers and Markdown export. The model chooses citation placement. Claims still need human verification. |
| Find on page | Implemented | Chromium checks hidden text omission and scrolling forward and backward through two visible matches. Search stays local. |
| Field insertion preview | Implemented for plain text | Chromium checks exclusion of password fields, cancellation, stale preview rejection, selected-text replacement and no form submit. Site-specific autosave can still occur. |
| Model selection | Implemented | Reads the API catalog, with automatic fallback; backend tests verify Madhav routing and Council plan access. |
| Writing review | Implemented | Chromium checks request, suggestion review and replacement; backend validates exact offsets and output. |
| Local writing insights | Implemented | Unit tests check word targets, audience-aware sentence guides, English clarity and tone cues, and Unicode passage offsets. Chromium checks local analysis without a request and a guided sentence rewrite through preview, apply and undo. |
| Reviewed rewrites, undo and redo | Implemented | Ten actions use the authenticated rewrite endpoint. Chromium checks passage-only submission, diff, explicit apply, undo, redo and stale-draft rejection. |
| Dictionary and writing preferences | Implemented | Dictionary validation and spelling-only suppression tested on server/client; Chromium checks learning a term. Goals and dialect reach server prompts. |
| Website pause | Implemented | Domain-boundary unit checks and Chromium verify automatic writing requests stop on a paused site. |
| On-page grammar | Implemented for standard fields | Chromium checks textarea corrections, stale-response protection and rich text formatting. |
| Inline highlights | Implemented | Closed shadow roots contain the overlay. Chromium checks production and diagnostic modes. |
| System/light/dark appearance | Implemented | Chromium checks both system appearance and persistent settings at narrow width. |
| Wide and compact workspace | Implemented | Account and writing layouts checked at 300, 400, 768 and 1200px; wide Writing separates draft and review. |
| On-page review | Implemented | Chromium covers local suggestions before consent, hover fixes, keyboard review, occurrence-specific dismissal, restore, bulk fix, undo and redo. Plain fields keep up to ten consecutive edits. |
| Inline rewrite | Implemented | Six styles use the authenticated rewrite route. Chromium checks a selected passage, diff, explicit apply, undo and stale response rejection. The sidebar offers additional styles. |
| Field privacy | Implemented with heuristics | Chromium covers password inputs, labels, masked fields and private regions. Unit tests verify cancellation of the sentence queue when field eligibility changes. |
| Additional server providers | Configuration ready | Radox and authenticated AntSeed gateway support automatic routing/failover; Logfare is explicit/manual only. Owner will add new credentials later; live inference on these integrations is not certified. |
| Login/signup/sign-out | Implemented | Built React app + unpacked MV3 tests cover Google PKCE callback, provisioning, signup email verification/resend, outage recovery and extension ACK. Real account consent remains a manual acceptance item. |
| Session refresh | Implemented | Unit tests check serialized token rotation, outages, revoked sessions, logout races and account switching. |
| Original Codic mark | Implemented | Native SVG source and matching 16–512px toolbar assets; no third-party logo dependency. |
| Full-page capture | Implemented with limits | Preview assembly/PNG link checked in Chromium. Capture requires the original tab, max 30 viewports, max 60M pixels and bounded session storage. Live context-menu capture is a manual acceptance item. |
| Smart Compose | Opt-in | Requires consent, grammar and Smart Compose settings. Broad website compatibility remains unverified. |
| Slash prompts and snippets | Existing | Separate website/command compatibility testing remains. |
| Browser actions | Review required for chat | Queue tests cover window and account isolation, ordering and single-use claims. Browser fixtures check editing before sending and preserving an existing draft. |
| Gmail/LinkedIn replies | Review before insertion | A Gmail DOM fixture checks thread isolation, stale draft refusal and preservation of existing formatting. Live Gmail and LinkedIn compatibility depends on site DOM. |
| YouTube/PDF helpers | Existing | Captions, built-in viewers and canvas restrictions can prevent access. |
| Citations | Existing | Generated from page metadata; no fabricated “copied to clipboard” claim in the context-menu handoff. |
| Security scanning / universal editor support | Not certified | No website scanning or autonomous code execution. |

See README.md for installation, backend rollout, privacy behavior, and tests.
