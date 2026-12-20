# Codic | Launch review and 60 full-stack improvements

## What is in the build

The review compared the [original work thread](codex://threads/01a266f8-b96b-7fa1-8fff-dca8b8c159dd) with GitHub main, the Codic source tree and local test runs. The thread requires access to the original Codex workspace.

| Area | Evidence in the repository | Still to verify |
| --- | --- | --- |
| Web and API | [Website and backend changes](https://github.com/codevaaa/cybercli-chat/commit/5bb133f) cover settings, voice, public pages, account checks, careers and provider health. | A production model answering through each paid and free route. A successful health check alone cannot establish this. |
| Desktop identity | The [device session checks](device-sessions.md) cover refresh, revocation of bound sessions and account-specific drafts. The packaged app uses a local identity fixture for sign-in, restart, expiry and logout tests. | Real email verification, OAuth, a long-running account on each signed installer and revocation across two physical devices. |
| Desktop notifications | Approvals, questions, interruptions, failures and update errors have distinct handling. Private previews are off by default. Provider errors can open the affected settings. | Lock-screen privacy, native notification delivery and focus behavior on all OS versions. |
| Browser extension | MV3 side panel, writing review, document checks, source previews, window-specific queues and draft confirmation are in the 1.8.0 source. | Chrome Web Store review, upgrades from installed releases and real mailbox/editor compatibility. |
| Distribution | [Release evidence](releases.md) covers Windows, Intel and Apple silicon Macs, and Linux package checks. | Signing, notarization, production update publication and rollback. The Windows freeze report still needs diagnostic evidence. |

**Release decision** — The unsigned 0.0.1 public preview is for testing. Keep stable promotion on hold until the P0 checks below have evidence from the actual distribution channel. Keep test credentials and sample accounts separate from customer data. These are proposed improvements and acceptance tests, not a list of shipped features.

## P0 · Identity and recovery

1. **Revoke individual devices.** Bind each device to a server session. After removal, both refresh and silent device registration from the old session must fail until a new login.
2. **Serialize refresh across windows.** Let the main process own one refresh promise per account. Expire a session with three windows open and verify one rotation and identical resulting state.
3. **Keep a pending draft through reauthentication.** Store the draft in the encrypted local account partition. A different account signing in must never see that draft.
4. **Test email verification on a second device.** Let signup explain how to return to the original desktop when the email opens on a phone. Reject an unrelated desktop handoff.
5. **Recover from sleep and offline startup.** Distinguish a network timeout from revoked access. Resume work after reconnect without prompting for credentials on every network change.
6. **Audit account changes.** Offer a recent-session timeline and a “Sign out other devices” action. Confirm the current session survives and history excludes tokens and full callback URLs.

Use [RFC 8252 on native app authorization](https://www.rfc-editor.org/rfc/rfc8252) and [Supabase session guidance](https://supabase.com/docs/guides/auth/sessions) when testing the browser handoff and token lifecycle.

## P0 · Distribution and updates

7. **Publish one release manifest.** Generate platform, architecture, version, size and digest from CI artifacts. Replace the old 0.1.12 fallback filenames in `backend/src/services/downloads/codicRelease.js` only when the real artifacts are published.
8. **Verify Windows signatures in CI.** Install on a clean VM and check the expected publisher for both the installer and installed executable before promoting a release.
9. **Notarize and test macOS builds.** Verify the notarization ticket and first launch on both Intel and Apple silicon after a browser download.
10. **Validate Linux distribution paths.** Run the AppImage on a clean supported distribution, document runtime prerequisites and offer a manual path if self-update is unavailable.
11. **Stage updates by cohort.** Send a candidate to internal machines first. Pause promotion on a crash spike and show the paused state in the release dashboard.
12. **Rehearse recovery from an interrupted update.** Test partial download, disk full and a bad digest. Keep the installed build runnable with an actionable retry and a verified recovery installer.

Windows now has [percentage staging and an operator pause](releases.md#windows-rollout-controls) across the API, download page and desktop. The automatic crash threshold, a staff-only deployment and signed upgrade rehearsal remain open.

### Check an installer candidate

Use the [Codic Desktop workflow](https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml) on main, via manual dispatch or with a dedicated `codic-v*` tag. Generic `v*` tags still target the legacy Codeva desktop. No Codic QA build publishes an update.

The **codic-qa-manifest** artifact contains **codic-qa.json**. Match the commit and version, then compare the file size and both hashes of the exact installer with the entry for the intended architecture. Expect seven files across three platforms. Windows includes an x64 installer, Linux includes x64 AppImage and deb packages, and macOS has separate Intel and Apple silicon dmg and zip files. A checksum can detect an incomplete download. Publisher verification and macOS notarization are separate release gates. Never serve the unsigned inventory as an update feed.

For interrupted downloads, the desktop invalidates the verified state on error and ignores late completion events. Tests cover low disk space, hash mismatch, changed version and failed publisher checks. A real install and recovery using two signed builds remains outstanding.

## P0 · Stability and real provider availability

13. **Investigate the Windows freeze with evidence.** Record bounded child-process counts, private memory and spawn failures in a local ring buffer. Correlate with Windows event times before attributing the reported cmd.exe error to Codic.
14. **Put a ceiling on simultaneous tools.** Share a machine-wide worker budget across chats. Queue excess work, expose its position, and release a slot on cancellation or crash.
15. **Clean up orphaned tools.** Track only processes created by Codic. After stopping a run, verify its process tree exits while user terminals remain open.
16. **Measure soak-test drift.** Replay eight hours of file watching, streamed responses and sleep/wake on a low-memory VM. Compare handles, memory and CPU against a clean idle baseline.
17. **Make readiness reflect actual service.** Report unconfigured routing separately from uptime. When no automatic model exists, show an administrator action before users start a chat.
18. **Verify one minimal generation per enabled deployment.** Use a synthetic prompt with a spending cap. Record route, outcome and latency, and withhold a route from automatic use after persistent failure.

### Stability checks available in the desktop source

**Settings → Debug → Workspace activity** shows command and Git slots, queue positions for the current window and terminal counts. Local recording is off by default. With recording enabled, up to 360 one-minute samples persist across restarts in the local Codic database. Choose **Stop and erase** to remove the sample table. Compare the last sample times with Windows Event Viewer before drawing conclusions. A hard shutdown can interrupt a write. A one-minute interval can miss a brief spike.

The main process shares six Git and command slots across windows. Up to twelve requests can wait for fifteen seconds. Closing a window cancels its queued and running commands. Signing out or quitting cancels all workspace requests. Interactive terminals have separate limits of five per window and eight per instance. These counters exclude independent agent runtimes, grandchildren and unrelated system processes. Private memory covers Electron processes when Windows exposes the metric. This is partial coverage of items 13–15. The low-memory soak test is outstanding.

Choose **Preview report** to review the exact text before copying it for support. The initial selection contains the release version, platform and agent status. You can remove those fields and include optional totals for command failures, queues and app memory. The peak uses the retained device samples, which may include earlier sessions. The report excludes process names, IDs, timestamps, private paths and raw logs. The performance trace is a separate file and can contain sensitive data.

The optional [route probes](../../backend/.env.example) use the configured free automatic routes. Three consecutive probe failures withhold the affected route until a successful probe. This state belongs to each running server. A shared account spending cap remains outstanding.

### Reproduce the Windows stability check

From the repository root, run `node scripts/codic-stability.mjs` with Node 24, PowerShell 7, the unpacked Windows build, installed desktop and backend dependencies and the MongoDB fixture binary from the [Windows job](../../.github/workflows/codic-desktop.yml). Set `MONGOMS_SYSTEM_BINARY` to the local test executable. The default app location is `codic/desktop/release/win-unpacked`. The script creates a disposable sandboxed profile and its own database. It runs six local streamed turns with changed project files, overlapping searches and two simulated suspend/resume events. It records app-level Windows handle counts, CPU, private memory, working set and renderer failures. The watchdog targets only the launched QA process.

On a dedicated low-memory test VM, use `node scripts/codic-stability.mjs --eight-hours > codic-soak.jsonl`. This schedules 96 turns at five-minute intervals and logs a baseline and a final idle sample. Check the trend over the full run. A one-time change after opening the first thread cannot establish a leak. Record VM memory, build hash and any actual system sleep or crash separately. The nine-hour test credential keeps the fixture isolated from production accounts. This test does not measure live session rotation, native file watcher delivery or OS power transitions.

## P1 · Provider controls and cost

19. **Explain provider setup errors.** Distinguish invalid base URL, unsupported model listing, rejected credentials, quota exhaustion and unknown model. Check that users can enter a model manually when listing returns 404.
20. **Preview the normalized request path.** Show the exact sanitized model and chat paths in the setup wizard. Cover trailing slash, custom path prefix and duplicate /v1 cases.
21. **Show capabilities by route.** Test tools, image input and streaming separately. Disable a mismatched option with an explanation before the first request.
22. **Enforce account-level spend limits.** Reserve an estimate before dispatch and reconcile reported usage after completion. Ensure parallel agents cannot overspend the same allowance.
23. **Make fallback visible.** Show the selected alias and actual route in private run details. Require explicit consent before crossing from a free route into a billable one.
24. **Test recovery without duplicate text.** Allow provider retries before the first visible token. A mid-stream disconnect must preserve partial output and let the user decide whether to restart.

### Provider and packaged workflow checks

When a custom endpoint stops streaming after visible output, Codic keeps the fragment and offers **Draft a follow-up**. Review the partial result and prior tool actions before sending. The packaged regression test checks for exactly one request and a single fragment. Account access and custom endpoint credentials have separate recovery actions.

The custom endpoint wizard shows the model list and chat URLs before saving. For a provider without model discovery, type the exact model IDs in **Models**. A successful catalog request does not verify chat access. Test a short message with the selected model. A rejected key, a billing or rate limit, and an unrecognized model now give different recovery hints without showing upstream response bodies.

Windows packaging on main runs the full walkthrough with an isolated database and simulated identity, voice and model responses. It exercises the built-in skills, a review and approved file edit, eight specialist responses, custom endpoint setup and tool use. A second test checks browser handoff, expiry, restart and sign-out. Pull requests run the offline screen checks. The desktop build always selects the reviewed in-process engine so an extra untracked package cannot change the local runtime.

## P1 · Alerts with a useful destination

25. **Add an account-scoped inbox.** Group related notifications by task, persist unread state, and reopen the exact affected turn after restart.
26. **Protect private work on lock screens.** Default to a generic notification with no project, prompt or filename. Offer opt-in previews per device.
27. **Set quiet hours by timezone.** Batch routine completions until morning, let users choose exceptions and test daylight saving transitions.
28. **Dismiss resolved approvals everywhere.** Use an approval ID and server state to close stale notices on other windows when the user answers once.
29. **Make failures recoverable in one action.** Route expired access to login, unsupported models to provider settings and unavailable tools to a diagnostic. Preserve unsent text.
30. **Explain notification permission state.** Add a test alert and a link to the relevant OS settings. Provide equivalent in-app feedback when permission is denied.

## P1 · One lead and up to eight specialists

31. **Choose parallelism per task.** Have the lead propose the smallest useful team, named outputs and token budgets. A one-file typo should run without eight parallel calls.
32. **Isolate concurrent edits.** Give writers separate worktrees with a recorded base commit. Surface a three-way conflict before integrating overlapping edits.
33. **Build a dependency view.** Mark each task waiting, active, blocked or complete. Changing a shared interface should invalidate only its dependent reviews.
34. **Allow targeted cancellation.** Stop one specialist without losing other results. Confirm the tool, stream and reserved budget are released together.
35. **Give the lead verifiable evidence.** Require each work result to include changed paths, executed tests, failures and assumptions. The final summary must distinguish a skipped test from a passing one.
36. **Resume a run after shutdown.** Checkpoint completed tasks and pending approvals. Ask before replaying side effects such as publication or deployment.

## P1 · Browser and extension

37. **Test real upgrades from 1.6.** Install an old profile, migrate to the new extension and confirm retained settings, correct account ownership and a clear choice about old local history.
38. **Exercise worker suspension.** Stop the extension worker between review and send. Each valid request must appear once in the originating window and expired items must disappear.
39. **Offer per-site access.** Let users opt into inline writing assistance for a chosen domain and revoke it immediately, including in already open tabs.
40. **Add a data preview for every remote operation.** For screenshots and citations, show the destination and selected content before dispatch, with a crop or redact option.
41. **Expand the editor compatibility matrix.** Cover Gmail drafts, LinkedIn replies, Docs, nested frames and IME input. When a target cannot be safely changed, offer copy only.
42. **Compare a response with its source.** Open an attached excerpt beside the generated answer. Flag a changed page or an unsupported citation instead of silently highlighting unrelated text.

Use the [Chrome service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) to design restart tests and the [Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security) for boundaries between web content and desktop operations.

## P2 · Skills, editor and project context

43. **Preview skill imports.** Show origin, version, license, scripts and required permissions before enabling a skill. Preserve the original attribution and reject name collisions.
44. **Track skill versions per project.** Store a reproducible manifest and show a diff before an upgrade. A failing revision should roll back independently of the app.
45. **Scope tool grants.** Make read, write, shell, network and browser permissions separate. A read-only specialist must fail a write attempt without changing the workspace.
46. **Detect duplicate workspaces safely.** Compare canonical paths and Git identity. Offer a history merge preview that keeps separate branches and never deletes a checkout.
47. **Link editor and desktop reviews.** Open a specific path and line in the preferred installed editor. If the source changed, show the original excerpt with a relocation prompt.
48. **Index large projects incrementally.** Honor exclusions, limit memory and process only changed files. Compare cold-start time and idle CPU on a large repository.

## P2 · Daily experience and accessibility

49. **Unify voice sessions.** Resume the same transcript when switching from chat to the voice page. Show recording, transcription and playback as separate states.
50. **Complete interface localization.** Translate account, billing, permission and recovery screens separately from the answer-language preference. Test long labels, composition input and fallback language.
51. **Provide a reduced-motion mode.** Respect the system preference across the desktop pet, 3D scenes and typing indicators. Pause animation while the window is hidden.
52. **Make the pet useful during long tasks.** Display the active task and the next required approval. Let the user mute or hide it without stopping a job.
53. **Make keyboard navigation testable.** Check focus return, Escape, menu positioning and visible focus at 200% zoom. Include screen-reader announcements for asynchronous failures.
54. **Explain usage across surfaces.** Show desktop, browser, web and API totals with timestamps and a CSV export. Reconcile one test account against the billing ledger.

## P2 · Monitoring and operations

55. **Trace a request across clients and servers.** Pass an opaque support ID from browser or desktop to the API and provider adapter. Exclude message bodies, credentials and personal file paths.
56. **Give users a diagnostic preview.** Allow inspection and removal of fields before exporting a support bundle. Test it against synthetic secrets and private workspace names.
57. **Measure time to first useful output.** Separate queueing, provider latency and rendering. Track the 95th percentile per client version with a simple regression budget.
58. **Test partial outages.** Simulate an unavailable database, identity provider, model and release feed individually. Keep unrelated controls usable and show a recovery action.
59. **Run a production canary after promotion.** With a dedicated test account, verify login, one small answer, usage recording, sign-out and a rejected stale session. Stop rollout on failure.
60. **Publish a release evidence page.** Tie every advertised build to a commit, CI run, verified signatures, known issues and recovery instructions. Hide unavailable downloads and label QA packages clearly.

The [manual account check](releases.md#live-account-check) runs the API flow in item 59. The local integration test covers success and cleanup after failure. A production run and enforcement by a promotion job are still required.

## Suggested sequence

Start with a test account, a provider with verified access and one clean Windows VM. Collect a sanitized session timeline, a real generation receipt and an install/update log. Repeat the distribution tests on macOS and Linux. Open the private beta in small groups, then prioritize the P1 issues that block daily use. Promote only after the release owner has checked the results against the exact binaries being distributed.
