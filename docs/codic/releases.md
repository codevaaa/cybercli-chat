# Codic release evidence

[Production installer catalog](https://cybercli-api.onrender.com/api/v1/downloads/codic) · [Desktop builds](https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml) · [Service status](https://www.cybermindcli.info/status)

## 0.2.9 · Internal QA

**Public launch is on hold.** The artifacts below are unsigned QA packages. They must stay out of the public download catalog and updater. The run is a fixed snapshot. Later changes to the repository do not change its contents.

| Evidence | Result |
| --- | --- |
| Source | [31b1d7d](https://github.com/codevaaa/cybercli-chat/commit/31b1d7dd68ab7f302124d1ac235233cb5b005363) |
| Packaging | [Run 50524498004](https://github.com/codevaaa/cybercli-chat/actions/runs/50524498004) passed seven jobs covering three builds, three native launch checks and the combined inventory. |
| Installer identities | Download the **codic-qa-manifest** artifact from that run while GitHub retains it. Match the exact filename, version, commit, byte count, SHA-256 and SHA-512. |
| Windows | Built an x64 NSIS installer. The unpacked Windows app passed a local stack walkthrough and browser sign-in checks with isolated fixtures. Publisher verification and signed upgrades remain outstanding. |
| macOS | Built DMG and ZIP for both architectures. The Intel and Apple silicon runners launched their native ZIP apps and reached login and the composer. Browser download, DMG install, signing and notarization remain outstanding. |
| Linux | Ubuntu 22.04 launched the x64 AppImage and the app extracted from the deb under Xvfb with libfuse2 installed. System package installation, desktop integration and signature verification remain outstanding. |
| Accounts | Local fixture tests cover restart, browser handoff, expiration, rotation, one-time draft restoration, device revocation and explicit sign-out. A real email and OAuth round trip on each signed build remains outstanding. |
| Providers | A configured route alone does not prove a generation completed. Verify a minimal response and reconcile its usage before enabling automatic routing. |
| Stability | The reported Windows freeze has no confirmed cause. Use Settings → Debug → Workspace activity for an opt-in local history. An extended low-memory test is outstanding. |

## Reproduce a launch check

The [native test](../../codic/desktop/scripts/verify-native-package.mjs) compares the app version, platform, CPU and resolved temporary profile, then verifies that the login page and message field load. CI downloads packaged artifacts from the matching build and checks file digests before launch. These checks run without an external account. The [workflow](../../.github/workflows/codic-desktop.yml) shows the exact runner setup.

On Linux, use the AppImage on a compatible desktop with FUSE 2 support or use the matching Debian package. Linux and macOS users need a verified manual download for each upgrade. Leave sandboxing enabled.

## If an update fails

1. Keep the current working installation. Save open work before restarting. Do not remove the local app data folder.
2. Check the [production catalog](https://www.cybermindcli.info/codic#codic-downloads) for a signed build for your OS and processor. If none is listed, keep the existing build and contact [support](https://www.cybermindcli.info/help).
3. Compare the file digest with the catalog. Check publisher information in your OS before opening the installer. If the signature, publisher or digest differs, discard the download and report its version and platform.
4. If a verified replacement is available, try that installer. After reopening Codic, verify the project list, account status and a small task before resuming work. Never share sign-in links, credentials, private workspace paths or prompt text with a diagnostic report.

## Before promoting a build

Add a separate entry here with the exact source commit, signing workflow, build IDs, publisher, certificate fingerprint, platform-specific signature or notarization evidence and download hashes. Include the verified source and destination versions for the upgrade test, a link to the recovery build, observed limitations, production canary outcome and the rollout decision. Keep unsigned builds clearly marked as QA. A new build requires its own evidence.

[Release checklist](upgrade-roadmap.md) · [Session recovery](device-sessions.md) · [Windows signing procedure](../../codic/desktop/README.md#user-content-windows-signing-rehearsal)
