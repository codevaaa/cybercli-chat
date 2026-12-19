# Kiro and Studio workflow inventory

Kiro's agent declares separate views for workflow recipes and runs. Studio's selection workflow opens a chat draft. The most useful distinction for a Studio implementation is whether a user prepared a draft, sent it or received a result. A history entry should claim only the stage Studio can verify.

## Reproduce the comparison

Run these commands in PowerShell from the repository root with Node.js. The [inventory script](../scripts/ide/kiro-inventory.mjs) uses only built-in modules. The [tests](../scripts/ide/kiro-inventory.test.mjs) use synthetic installations and work without Kiro.

```powershell
node --test scripts/ide/kiro-inventory.test.mjs
$exe = Join-Path $env:LOCALAPPDATA 'Programs\Kiro\Kiro.exe'
(Get-Item -LiteralPath $exe).VersionInfo | Select-Object ProductName, ProductVersion
$report = node scripts/ide/kiro-inventory.mjs $exe | ConvertFrom-Json
$report.kiroPackages | Format-Table
$report.agent, $report.studio | Select-Object name, version, commandCount, viewCount, sha256
$report.agent.commandFamilies
$report.agent.specNavbar | Format-Table
$report.agent.views
$report.agent.commands | Where-Object { $_ -match '\.(workflows|sessionTree|spec)\.' }
```

The script accepts the installation directory or uses the parent of a supplied `Kiro.exe` path. Windows file properties provide the independent executable version check. The script reads `resources/app/package.json`, direct `resources/app/extensions/*/package.json` files and [Studio's source manifest](studio-client/package.json). It skips directories without manifests, rejects malformed JSON and requires one agent published by `kiro`. It writes JSON to standard output. It does not launch Kiro, read profiles, load extension code, contact services or report settings values.

## Observations

The Windows product and application package both reported **Kiro 1.6.42**. Of 97 bundled extension manifests, four declared the publisher `kiro`. The agent and authentication packages reported 1.1.1344, with 156 and zero command declarations respectively. The remote and dev container packages reported 0.0.1 with six and seven commands respectively. The application and agent manifests identify the license as AWS-IPL.

| Manifest input | SHA-256 of file bytes |
| --- | --- |
| `resources/app/package.json` | `438580cfc6b701c6865050e276c42b23697a122241631a85c4753c3a4541572e` |
| `resources/app/extensions/kiro.kiro-agent/package.json` | `c808073214052aef2fff43583c39682c95a2ea41ab8fb485db8070ee063ec54a` |
| `editors/studio-client/package.json` at `be7b315` in the local checkout | `a3287e411f9b5f580e9fbfcbca0e95070e226addd74856827186da51e75d089d` |

The table below compares only the two extension manifests. The script always reads the current checkout, so Studio counts can change. Line ending conversions can change file digests.

| Declaration | Kiro agent 1.1.1344 | Studio 0.3.1 at `be7b315` |
| --- | ---: | ---: |
| VS Code engine range | `^1.106.0` | `^1.139.0` |
| Unique command IDs | 156 | 28 |
| Views / containers | 20 / 8 | 2 / 1 |
| Menu entries / menu locations | 235 / 15 | 18 / 6 |
| Palette entries with literal `when: false` / total palette entries | 46 / 98 | 5 / 5 |
| Keybinding entries | 18 | 0 |
| Configuration property keys | 13 | 6 |
| Chat participants / participant slash commands | 1 / 0 | 1 / 5 |

Commands can appear in multiple menus. Some menu conditions depend on the workspace, sign-in or active editor. Two keybinding entries remove a default find shortcut in particular contexts. Commands can also be registered at runtime. For example, [Studio's spec explorer](studio-client/specExplorer.cjs) registers `codeva.openSpecPage` directly and opens the host's MCP picker. Raw command counts cannot measure visible features or independent agents.

## Workflow comparison

The middle column describes Studio source at `be7b315`. The final column proposes checks for future work. Command counts in parentheses use the second dot-separated segment of each Kiro command ID, including IDs beginning with an underscore. Related commands in other groups are counted separately.

| Installed declaration | Studio implementation | Next check for equivalent behavior |
| --- | --- | --- |
| `workflows` (7) covers create, edit, delete, refresh, run, enable and disable. The two views separate recipes and runs. | [Selection workflows](studio-client/workflows.cjs) store custom prompts per workspace and prepare drafts for review. | Cancel a draft, edit its recipe and reopen the workspace. Verify the UI never calls that draft a completed run. |
| `spec` (16) includes previous, next, document review, rename and run all. Twelve navigation entries cover four variants. | [Specifications](studio-client/specs.cjs) use requirements, design and tasks for both features and bugs. [Task handoff](studio-client/taskHandoff.cjs) handles individual tasks. | Open two specs with identical task titles. Test navigation, edits and task confirmation against the intended folder and document. |
| `editorActions` (7) includes six submenu actions plus a diagnostic fix. A separate terminal action adds context. | [Studio workflows](studio-client/workflows.cjs) offer review, tests, refactoring and explanation. [Workbench](studio-client/workbench.cjs) supports inline edits. | Change the selection during review. Verify the old draft cannot pick up new content. |
| `hooks` (5) includes a UI, deletion and migration actions. `steering` (4) and `skills` (1) include guidance and skill management. | [Spec explorer](studio-client/specExplorer.cjs) offers steering and opt-in review on save. [Skill versions](studio-client/skillVersions.cjs) support local pinning, comparison and rollback. | Verify which events fire, how a user disables them and whether changing trust cancels a pending review. |
| `mcp` (20) includes server lifecycle, tool toggles, a tool test and diagnostics. | [Spec explorer](studio-client/specExplorer.cjs) delegates to `workbench.mcp.listServer`. | Check what the packaged host already provides before adding tool controls. Keep tool invocation separate from listing. |
| `sessionTree` (18) includes pinning, search, local and cloud actions. `memory` (5) and `memoryManager` (2) include import, export, sync and deletion. | [Workbench](studio-client/workbench.cjs) opens projects and their dossiers. [Chat](studio-client/chat.cjs) integrates with host chat. | Distinguish project history, chat sessions and retained project guidance. Check workspace isolation and deletion for each. |
| `codeReview` (3) includes a report, refresh and settings. A separate `discussHunk` command references a diff section. | [Workbench](studio-client/workbench.cjs) opens pending reviews, sends decisions and handles checkpoints. | Confirm the exact revision under discussion and preserve edits made after the diff opened. |
| `sandboxes` (9) includes creation, connection, stop, resume and deletion. Two further packages contribute remote and container commands. | [Studio preview](studio-client/preview.cjs) supports previewing a project. | Establish service ownership, isolation, stop and cleanup behavior before claiming remote execution parity. |

### Specification navigation

The script extracts the variant from equality checks in the agent's `spec/editor/navbar` menu. In manifest order, `requirements-first` and `fast-task` each list requirements, design and tasks. `design-first` lists design, requirements and tasks. The `bugfix` entries target a bug report, design and tasks. Manifest paths refer to `bugfix.md` for the bug report. Studio writes the bug report in `requirements.md`. An importer would need to account for this difference and preserve existing files. Menu order alone cannot establish how the agent generates documents.

## Evidence limits

REA's separate read-only desktop scan examined 6,853 installation entries and probed 24 files. It inferred Electron packaging from `resources/app/package.json`. The session evidence ID was `ev_50b900d7c0eca81b504594df0b5c276131a727b209f53b5e70cd4e0737d3995e`. The scan covered selected metadata and ranges. The file hashes above come from the independent manifest script.

Manifest declarations and Studio source establish the available integration points. Runtime visibility, hosted agent behavior, model routing, hidden prompts, cloud persistence and actual execution outcomes remain unverified. Studio uses its own code and API. See the [workflow guide](kiro-workflows.md) for local usage and packaged acceptance checks.
