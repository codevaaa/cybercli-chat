# Codic release evidence

[Production installer catalog](https://cybercli-api.onrender.com/api/v1/downloads/codic) · [Desktop builds](https://github.com/codevaaa/cybercli-chat/actions/workflows/codic-desktop.yml) · [Service status](https://www.cybermindcli.info/status)

## 0.2.9 · Internal QA

**Public launch is on hold.** The artifacts below are unsigned QA packages. They must stay out of the public download catalog and updater. The run is a fixed snapshot. Later changes to the repository do not change its contents.

| Evidence | Result |
| --- | --- |
| Source | [157e8b9](https://github.com/codevaaa/cybercli-chat/commit/157e8b9589c6807ed6c8827aa4004333a8d1e704) |
| Packaging | [Run 50491661139](https://github.com/codevaaa/cybercli-chat/actions/runs/50491661139) passed all three OS jobs and the combined inventory check. |
| Installer identities | Download the **codic-qa-manifest** artifact from that run while GitHub retains it. Match the exact filename, version, commit, byte count, SHA-256 and SHA-512. |
| Windows | x64 NSIS installer. Package walkthrough passed. No verified Codic publisher or signed upgrade chain. |
| macOS | DMG and ZIP for Intel and Apple silicon. Signing, notarization and first launch on each architecture remain outstanding. |
| Linux | x64 AppImage and deb. Clean machine launch and signature verification remain outstanding. |
| Accounts | Local fixture tests cover restart, browser handoff, expiration, rotation, one-time draft restoration, device revocation and explicit sign-out. A real email and OAuth round trip on each signed build remains outstanding. |
| Providers | A configured route alone does not prove a generation completed. Verify a minimal response and reconcile its usage before enabling automatic routing. |
| Stability | The reported Windows freeze has no confirmed cause. Use Settings → Debug → Workspace activity for an opt-in local history. An extended low-memory test is outstanding. |

## If an update fails

1. Keep the current working installation. Save open work before restarting. Do not remove the local app data folder.
2. Check the [production catalog](https://www.cybermindcli.info/codic#codic-downloads) for a signed build for your OS and processor. If none is listed, keep the existing build and contact [support](https://www.cybermindcli.info/help).
3. Compare the file digest with the catalog. Check publisher information in your OS before opening the installer. If the signature, publisher or digest differs, discard the download and report its version and platform.
4. If a verified replacement is available, try that installer. After reopening Codic, verify the project list, account status and a small task before resuming work. Never share sign-in links, credentials, private workspace paths or prompt text with a diagnostic report.

## Before promoting a build

Add a separate entry here with the exact source commit, signing workflow, build IDs, publisher, certificate fingerprint, platform-specific signature or notarization evidence and download hashes. Include the verified source and destination versions for the upgrade test, a link to the recovery build, observed limitations, production canary outcome and the rollout decision. Keep unsigned builds clearly marked as QA. A new build requires its own evidence.

[Release checklist](upgrade-roadmap.md) · [Session recovery](device-sessions.md) · [Windows signing procedure](../../codic/desktop/README.md#user-content-windows-signing-rehearsal)
