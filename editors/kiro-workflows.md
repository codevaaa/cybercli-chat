# Editor workflows and compatibility

## What was checked

See the [reproducible manifest inventory](kiro-inventory.md) for the exact inputs, workflow comparison and limits of this inspection.

The installed Kiro 1.6.42 Windows application was inventoried with REA's desktop application inspection. The application directory showed Electron packaging. Inspection covered 6,853 entries in that view. A separate inspection of the installed extension manifests found 97 directories with a package manifest, including the Kiro agent, authentication, remote development and dev container extensions.

The local agent manifest reported version 1.1.1344, one chat participant, 156 command contributions and 20 views. Among the command families were MCP (20), session tree (18), specs (16), sandboxes (9), workflows (7), editor actions (7), memory (5) and hooks (5). Counts refer to command IDs grouped by their second segment. They are not counts of independent agents or tests of server features. No separate SKILL.md file was found in the installed agent extension tree. Embedded or server-backed instructions cannot be ruled out.

The installed agent license identifies AWS-IPL. MrCodevaa implements its own commands and uses the Codeva API. This review did not redistribute the installed extension, prompts, bundled data or Kiro authentication. Related public guides cover [specs](https://kiro.dev/docs/specs/), [hooks](https://kiro.dev/docs/hooks/) and [skills](https://kiro.dev/docs/skills/).

## Mapping

| Workflow | Available in Studio source | Remaining work |
| --- | --- | --- |
| Feature and bug specifications | Create local requirements, design and checklist files or request an authenticated draft. Navigate between pages and review an individual task before handoff. | Show a full-document diff and coordinate multiple task reviews. |
| Skills | Review Markdown from .codeva, .agents or .kiro project skill directories. Pin one revision, compare changes and restore the previous pin. | Cross-machine manifests. |
| Steering and hooks | Project guidance and an opt-in prompt to prepare a review on save. | More lifecycle events with per-event consent and history. |
| Agent workflows | Four built-in selection prompts and custom workspace prompts with create, edit and delete controls. | Saved runs, cancellation and resumable execution. |
| MCP | Open the editor's MCP server list. | Per-tool controls and diagnostics. |
| Sessions and project memory | Native chat and the studio project association. | A persistent multi-workspace tree, retention settings and inspectable memory. |
| Review | Dossier reviews, task status, checkpoints and diff controls. | Threaded inline discussions and grouped suggested changes. |
| Remote and sandbox execution | No Kiro cloud session or remote infrastructure is used. | A separate authenticated execution service, isolation and resource limits. |

## Navigate a specification

1. In a trusted local workspace, expand a specification under **Specs & workflows** and open one of its pages.
2. Use the editor title arrows to move through **Requirements → Design → Tasks**. The first and last pages show only the available direction. For a bugfix, the requirements page contains the bug report.
3. Use the list button between the arrows or run **MrCodevaa: Go to Specification Page** in the Command Palette. Choose a page by name or press Escape to stay where you are.

Navigation follows the active file's workspace folder, even when another folder has a specification with the same name. It keeps unsaved edits in the editor and uses the existing Markdown files. If the active editor, document or selection changes while choosing a page, select it again. Missing or linked pages cannot be opened through these controls.

## Create a selection workflow

1. In a trusted local workspace, open **Specs & workflows → Agent workflows → Create workflow**. Choose a unique name and enter a single line of instructions. For example, try “List the keyboard interactions in this component and identify any missing focus handling.”
2. Select text in a project file. Right-click the selection, choose **MrCodevaa: Choose an Agent Workflow**, then pick the saved workflow. Review the instructions and selection in the chat draft before sending.
3. Use **Edit workflow** to rename a workflow or change its instructions. **Delete workflow** asks for confirmation. The four built-in prompts remain available.

Studio stores up to 32 names and prompts in the editor's local workspace state. The name limit is 60 characters and the instruction limit is 2,000. Keep credentials out of both fields. Studio adds up to 12,000 selected characters only when preparing the draft. It cancels if the selection or document changes while choosing a workflow.

## Use a project skill

1. In a trusted local folder create .codeva/skills/review/SKILL.md. Add instructions, optionally with single-line version and license fields in the Markdown frontmatter. The picker also recognizes .agents/skills and .kiro/skills inside the project.
2. Choose **Project skills** from the specifications view or run **MrCodevaa: Review Project Skill**. The source folder distinguishes identically named skills.
3. Read the file, enter a task, review the metadata and choose **Prepare draft**. The editor opens a partial query. Review it before sending. Cancellation, untrusted workspaces, linked files, unsaved changes or edits during review prevent insertion.
4. Run `node --test editors/studio-client/*.test.cjs scripts/ide/release-tools.test.mjs` after installing the IDE release tools. Run `node editors/verify.mjs` against the prepared checkout. These checks do not replace launching and signing a packaged editor.

## Pin a project skill

1. Open **Specs & workflows → Skill versions** or run **MrCodevaa: Manage Skill Versions**. Choose a trusted project and a skill by source folder. Select **Pin project version**. Inspect the Markdown, version, license and digest before confirming.
2. When the project file changes, **Project skills** offers **Review pinned version**, **Compare with project file** or **Manage versions**. The comparison shows two read-only snapshots. The pinned version stays selected until you change or remove the pin. Preparing a chat draft still requires confirmation.
3. To adopt an edit, select **Replace pin**. **Compare previous version** shows the last saved revision alongside the active pin. **Roll back pin** swaps the two revisions after confirmation. These controls leave the project file untouched.
4. Choose **Remove pin** to delete both saved revisions. This also works when the skill file has been deleted. Close any open comparisons to dismiss their previews.

The editor stores at most two reviewed Markdown snapshots per skill in its local SecretStorage. The canonical project folder, source and name identify each pin. The snapshots omit scripts, task prompts and tool permissions. Renaming a folder creates a different identity. Remove pins before moving a project. The ordinary last-used digest remains in workspace state. Pins stay local to this editor profile. A missing or invalid project skill cannot produce a draft from a stored pin.

### Windows acceptance check

After packaging, run `node scripts/ide/verify-packaged-studio.mjs` from the repository root. It checks the setup digest and compares the unpacked Studio extension with its canonical files, then opens a disposable copy with a temporary profile. The native test checks both page arrows and a direct jump to Tasks before exercising the checklist and task handoff. It also pins a skill, edits the fixture, opens the comparison, replaces the pin while the previous notification can still be visible, rolls back and removes the pin. It verifies the workspace edit survives rollback. See `artifacts/codeva-editor/packaged-studio.json` for the local result. This check leaves setup execution, signing and live account testing to the release owner.
