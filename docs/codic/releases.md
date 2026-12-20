# Codic release evidence

[Production installer catalog](https://cybercli-api.onrender.com/api/v1/downloads/codic) · [Desktop builds](https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml) · [Service status](https://www.cybermindcli.info/status)

## 0.0.1 · Public preview

[Download](https://github.com/codevaaa/cybercli-chat/releases/tag/codic-preview-0.0.1) · [SHA-256 checksums](https://github.com/codevaaa/cybercli-chat/releases/download/codic-preview-0.0.1/SHA256SUMS.txt) · [Build and native tests](https://github.com/codevaaa/cybercli-chat/actions/runs/50592179915) · [Publication checks](https://github.com/codevaaa/cybercli-chat/actions/runs/50592905489)

The version sequence restarted at 0.0.1 after the 0.2.x test builds. **Use the manual installer.** Older previews have a higher version number and will not automatically downgrade. Back up local work before switching builds. The installers are unsigned and the Mac images are unnotarized. Keep your operating system protections enabled.

1. Open Codic and select **Continue with Codeva** or **Create account**. Finish in the same browser profile using email or Google.
2. If the browser cannot return directly, compare the eight characters on both screens. Choose **Connect this computer** only if you initiated the request and the codes match.
3. Wait for **Codic is connected** and reopen the desktop app. A cancelled sign-in cannot overwrite your account. The [sign-in guide](device-sessions.md#browser-return-on-001) explains recovery, restart and time limits.

[Source 9bfdaea](https://github.com/codevaaa/cybercli-chat/commit/9bfdaeafd79c2b8d5e339999b8fa795af4839bf4) passed the Windows, Linux and both macOS architecture checks. Chrome integration checks use deployed website assets, simulated identity responses and a local API. A live account, provider usage, an extended Windows stability run and signed updates still need verification before stable distribution.

## 0.2.10 · Public preview

[Download](https://github.com/codevaaa/cybercli-chat/releases/tag/codic-preview-0.2.10) · [SHA-256 checksums](https://github.com/codevaaa/cybercli-chat/releases/download/codic-preview-0.2.10/SHA256SUMS.txt) · [Seven build and launch checks](https://github.com/codevaaa/cybercli-chat/actions/runs/50548825779) · [Publication checks](https://github.com/codevaaa/cybercli-chat/actions/runs/50549493908)

The preview ships an animated welcome screen, keyboard-accessible chat and project menus, and a browser return that waits for confirmation from Codic. See [browser sign-in and recovery](device-sessions.md#browser-return-on-001).

Windows, Linux and both Mac architectures passed the native checks at [ec66425](https://github.com/codevaaa/cybercli-chat/commit/ec6642594ddb0b1f87bf219b4fcab7655fd9416d). Windows tests exercised renewal and restart with simulated identity data. A separate browser check exercised the deployed JavaScript and a simulated Google exchange. Real customer account sign-in, hosted model generation, and an extended Windows stability run remain open.

These installers are unsigned and Mac images are not notarized. Use manual downloads only. Keep the stable feed disabled until signed update and recovery tests pass.

### Refresh the website after publication

Download the matching `codic-qa-manifest` artifact from the successful build. From the repository root run `node scripts/codic-preview-catalog.mjs path/to/codic-qa.json`. It checks the source commit, version, platform set, public URLs, sizes and GitHub digests before writing the website catalog. Run `node --test scripts/codic-preview-catalog.test.mjs` and the frontend tests. Review the generated JSON and check the public downloads before pushing. Revert the catalog to the previous verified release if distribution needs to roll back.

## 0.2.9 · Public preview

[Download the public preview](https://github.com/codevaaa/cybercli-chat/releases/tag/codic-preview-0.2.9) · [Installer checksums](https://github.com/codevaaa/cybercli-chat/releases/download/codic-preview-0.2.9/SHA256SUMS.txt) · [Publication checks](https://github.com/codevaaa/cybercli-chat/actions/runs/50527623823)

**These five preview downloads are unsigned.** The Mac disk images are not notarized. Keep OS protections enabled and use a test workspace. Signed production distribution and automatic updates remain on hold. The preview workflow rechecked seven build outputs against the CI manifest, excluded the two Mac ZIPs and verified the five installer digests and checksum file on GitHub before publication. The Windows download name uses hyphens in place of spaces.

| Evidence | Result |
| --- | --- |
| Source | [dba4793](https://github.com/codevaaa/cybercli-chat/commit/dba4793e7a8cea2379abcc0cc20fc03e70e09781) |
| Packaging | [Run 50526827778](https://github.com/codevaaa/cybercli-chat/actions/runs/50526827778) passed seven jobs covering three builds, three native launch checks and the combined inventory. |
| Installer identities | Download the **codic-qa-manifest** artifact from that run while GitHub retains it. Match the exact filename, version, commit, byte count, SHA-256 and SHA-512. |
| Windows | Built an x64 NSIS installer. The unpacked Windows app passed a local stack walkthrough and browser sign-in checks with isolated fixtures. Publisher verification and signed upgrades remain outstanding. |
| macOS | Built DMG and ZIP for both architectures. The Intel and Apple silicon runners launched both a copy from the mounted DMG and the native ZIP app. Login and the composer loaded. Browser download, Finder installation, signing and notarization remain outstanding. |
| Linux | Ubuntu 22.04 launched the x64 AppImage and the app extracted from the deb under Xvfb with libfuse2 installed. System package installation, desktop integration and signature verification remain outstanding. |
| Accounts | Local fixture tests cover restart, browser handoff, expiration, rotation, one-time draft restoration, device revocation and explicit sign-out. A real email and OAuth round trip on each signed build remains outstanding. |
| Providers | A configured route alone does not prove a generation completed. Verify a minimal response and reconcile its usage before enabling automatic routing. |
| Stability | The reported Windows freeze has no confirmed cause. Use Settings → Debug → Workspace activity for an opt-in local history. An extended low-memory test is outstanding. |

## Windows rollout controls

First use a separate internal feed and trusted test installations. Check identity, one small generation, the usage receipt, installation and recovery before approving any public release. A random percentage does not restrict access to staff.

With a signed, approved release and the public release switch enabled, set **CODEVA_CODIC_WINDOWS_ROLLOUT_PERCENT** on the API service. Restart all service instances together and check the catalog and update feed. Never promote automatically on elapsed time alone.

| Setting | Result |
| --- | --- |
| 0 or malformed | Pause the Windows catalog, download redirects and update manifest. The website displays the pause. |
| 1–99 | Offer automatic updates to approximately that percentage of installations. The signed manual download stays public. |
| 100 or missing | General availability. Missing preserves existing deployments. New setups should explicitly start at 0. |

The API includes the [electron-updater staging percentage](https://www.electron.build/docs/features/auto-update/) in the Windows manifest for staged releases. The desktop checks agreement with the catalog and rechecks release eligibility before restart, including on idle installs. A reduced percentage forces a fresh update check. If failures rise, set the value to 0 and check the catalog, manifest and both redirects again. The pause cannot recall previously downloaded installers, direct CDN links or installed versions. Keep the last known working build available through a separate recovery channel and issue fixes with a higher version.

Run `node --test scripts/verify-rollout.mjs` from `codic/desktop` after installing the backend and desktop dependencies. This exercises the real API route and updater cohort logic against two synthetic installation IDs. No report of crashes is sent. Monitoring, the internal cohort, approval and the decision to pause remain manual.

## Reproduce a launch check

The [native test](../../codic/desktop/scripts/verify-native-package.mjs) compares the app version, platform, CPU and resolved temporary profile, then verifies that the login page and message field load. CI downloads packaged artifacts from the matching build and checks file digests before launch. These checks run without an external account. The [workflow](../../.github/workflows/codic-desktop.yml) shows the exact runner setup.

On Linux, use the AppImage on a compatible desktop with FUSE 2 support or use the matching Debian package. Linux and macOS users need a verified manual download for each upgrade. Leave sandboxing enabled.

## If an update fails

1. Keep the current working installation. Save open work before restarting. Do not remove the local app data folder.
2. Check the [production catalog](https://www.cybermindcli.info/codic#codic-downloads) for a signed build for your OS and processor. If none is listed, keep the existing build and contact [support](https://www.cybermindcli.info/help).
3. Compare the file digest with the catalog. Check publisher information in your OS before opening the installer. If the signature, publisher or digest differs, discard the download and report its version and platform.
4. If a verified replacement is available, try that installer. After reopening Codic, verify the project list, account status and a small task before resuming work. Never share sign-in links, credentials, private workspace paths or prompt text with a diagnostic report.

## Live account check

Run the [manual account check](../../.github/workflows/codic-production-canary.yml) on main after a server deployment, before increasing the update percentage. Configure the **codic-canary** GitHub environment for main with required reviewers. Use a dedicated verified account that supports password login, allows the automatic model and has no other traffic. Set **CODIC_CANARY_EMAIL**, **CODIC_CANARY_PASSWORD** and the matching Supabase **CODIC_CANARY_USER_ID** as environment secrets. The workflow uses the same Supabase URL and public anonymous key as the desktop build. Keep these account credentials out of Render, application bundles and repository files.

Each run creates one temporary device binding, issues and redeems a one-time ticket, rotates the desktop session and requests a single short title with a 40-token output limit. The request may incur charges. The check requires exactly one additional Codic usage entry with positive input and output counts. It revokes only its own device, checks the stale access and refresh responses, then signs out the dedicated Supabase session using local scope. A revoked device can remain in account activity.

A passing log contains a timestamp and token counts. A failed step exits nonzero. Hold promotion on failure and inspect any cleanup warning before retrying. No rollout setting changes automatically. This exercises production API contracts and leaves browser OAuth, verification email, updater and OS installation tests separate.

To test with local fixtures only, run `node --experimental-test-module-mocks --test scripts/verify-codic-stack.test.js` in backend using Node 24. The test routes Supabase and model calls to test doubles and uses an isolated database.

## Before promoting a build

Add a separate entry here with the exact source commit, signing workflow, build IDs, publisher, certificate fingerprint, platform-specific signature or notarization evidence and download hashes. Include the verified source and destination versions for the upgrade test, a link to the recovery build, observed limitations, production canary outcome and the rollout decision. Keep unsigned builds clearly marked as QA. A new build requires its own evidence.

[Release checklist](upgrade-roadmap.md) · [Session recovery](device-sessions.md) · [Mac signing procedure](../../codic/desktop/README.md#macos-signing-rehearsal) · [Windows signing procedure](../../codic/desktop/README.md#user-content-windows-signing-rehearsal)
