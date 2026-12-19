# Studio 0.3 implementation and release evidence

## Reference inventory

On 12 December 2026 the installed Kiro 1.6.42 agent extension was version 1.1.1344. Its packaged manifest had SHA-256 `c808073214052aef2fff43583c39682c95a2ea41ab8fb485db8070ee063ec54a`. A full REA MCP application analysis lost its transport. A bounded REA CLI 6.4.0 analysis inventoried the exact installed `package.json` and `package.nls.json` pair, totaling 88,496 bytes. Evidence ID `ev_45244105118404d271cba7ab2e1f490b1c4f69e7b78a6d3276871ab06f1268ba` covers only those two files. It parsed no JavaScript. The details below come from reading the manifests directly.

| Observed packaged contribution | Independent Codeva implementation | Remaining scope |
| --- | --- | --- |
| Spec explorer and requirements, design, bugfix and task commands | Native tree, feature and bugfix drafts, Markdown documents, task toggles, chat and project handoff | No automatic run-all or inline spec diff viewer |
| Steering and agent hooks | Explicit project guidance and an opt-in prompt on save | No general hook execution engine |
| Powers, workflow recipes, MCP status | Four selection workflows and native MCP server list | No remote catalog, recipe scheduler or cloud sandbox |
| Sessions, memory, chat and account views | Existing native chat, Codeva project storage, account and preferences | No cloud memory or Kiro session synchronization |

These observations cover declared contributions. They do not establish Kiro's runtime layout, server behavior, account state or complete product parity. The implementation uses Codeva's own UI, model gateway and account.

## Windows candidate

The unsigned Inno user installer is `artifacts/codeva-editor/MrCodevaa-win-x64-setup.exe`. The version is `1.139.0-codeva.1797061531389`. The build reused the compiled Code-OSS 1.139.0 Windows workbench, replaced the Studio extension and applied the runtime package overlay. The installer contains 236,087,924 bytes with SHA-256 `d5b0d7a76d62f68c5929e1c8d5b9c8cf7c524a094beef69060f2dab51f10ca9c`. Keep this build local until release testing and signing.

- Studio 0.3.1 passed 28 tests. In the previous 25-test run the two spec modules had combined 95.18% line coverage, 80.90% branch coverage and 94.12% function coverage. Four packaging and four build-tool compatibility tests also passed. The editor verifier confirmed the pinned checkout and packaged client source.
- Native Electron smoke checks passed in an isolated profile on a copy of the packaged app in the Windows temporary directory. The renderer initially crashed when run directly in the development checkout. The same runtime launched from the temporary location. The installer was not run against the user's profile.
- Native checks covered a local spec draft, three persisted files, a completed task, branding and About, signed-out chat, language and style persistence, and selected terminal output in an unsent draft. See `artifacts/codeva-editor/spec-smoke/checklist.png` and `artifacts/codeva-editor/native-chat/evidence.json`.
- The original upstream production lock reported 16 advisories. The runtime overlay applied 19 version or removal decisions and verified 8,368 files. A separate npm audit of 212 packaged dependency manifests reported zero advisories. The audit excludes prebundled code, native dependencies and user extensions.
- The release toolchain uses glob 15.0.3 through a local callback adapter for ASAR and temporary directory cleanup. The full `scripts/ide` npm audit reported zero advisories after reinstalling the pinned lock. Reapplying the overlay in an isolated directory produced the exact archive SHA-256 `36d951b6169bc10cec3ab05768a06e3dfab171bb24bd43ce1a48d42529feac63`. All 16 shipped Studio client files matched their canonical sources byte for byte.
- The spec API was tested with controlled responses. Production sign-in, real metered generation, the service deployment, a clean Windows installation, and full regression testing of every upstream package consumer remain unverified. The runtime package changes apply to Windows only.
