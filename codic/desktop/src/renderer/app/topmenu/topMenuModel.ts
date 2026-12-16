import type { CodicEditorInfo, GitStatusInfo } from '../../../shared/contracts'
import type { ProjectAction } from '../dialogs/dialogLogic'

export const preferredEditor = (editors:CodicEditorInfo[],id:unknown) => editors.find(editor=>editor.id===id) ?? editors[0]

export interface TopMenuInput {
  cwd: string | null
  editors: CodicEditorInfo[]
  scripts: ProjectAction[]
  git: GitStatusInfo | null
}

export type TopMenuEntry =
  | { kind: 'command'; id: string; label: string; danger?: boolean }
  | { kind: 'label'; id: string; label: string }
  | { kind: 'radio'; id: string; label: string; checked: boolean }
  | { kind: 'note'; id: string; label: string }
  | { kind: 'editor'; id: string; label: string; editorId: string }
  | { kind: 'script'; id: string; label: string; scriptId: string; name: string; command: string }

/** Working-tree summary from gitOps status: changed files plus the +ahead / -behind commit counts. */
export function gitChangesLabel(git: Pick<GitStatusInfo, 'changed' | 'ahead' | 'behind'>): string {
  const files = git.changed === 1 ? '1 change' : `${git.changed} changes`
  return `${files} \u00b7 +${git.ahead} / -${git.behind}`
}

/**
 * The project / new-thread menu item set, in order. Kept pure so the whole set is
 * unit-tested without the DOM, and so "Open in editor" stays Codic's own wording.
 */
export function buildTopMenu(input: TopMenuInput): TopMenuEntry[] {
  const { cwd, editors, scripts, git } = input
  const out: TopMenuEntry[] = [
    { kind: 'command', id: 'newThread', label: 'New thread' },
    { kind: 'label', id: 'label:environment', label: 'Environment' },
    { kind: 'radio', id: 'env:this-machine', label: 'This machine', checked: true },
    { kind: 'label', id: 'label:open-in-editor', label: 'Open in editor' },
  ]
  if (!cwd) out.push({ kind: 'note', id: 'note:no-project', label: 'Open a project first' })
  else for (const ed of editors) out.push({ kind: 'editor', id: `editor:${ed.id}`, label: ed.label, editorId: ed.id })
  if (cwd) {
    out.push({ kind: 'label', id: 'label:scripts', label: 'Project scripts' })
    for (const s of scripts) out.push({ kind: 'script', id: `script:${s.id}`, label: `Run ${s.name}`, scriptId: s.id, name: s.name, command: s.command })
    out.push({ kind: 'command', id: 'addScript', label: 'Add project script\u2026' })
    out.push({ kind: 'command', id: 'schedule', label: 'Schedule a task\u2026' })
    out.push({ kind: 'command', id: 'icon', label: 'Project icon\u2026' })
  }
  if (cwd && git) {
    out.push({ kind: 'label', id: 'label:git', label: 'Git' })
    if (git.isRepository) {
      out.push({ kind: 'note', id: 'git:branch', label: git.branch ? `Branch: ${git.branch}` : 'Detached HEAD' })
      out.push({ kind: 'command', id: 'commit', label: 'Commit changes\u2026' })
      out.push({ kind: 'command', id: 'branch', label: 'Branches\u2026' })
      out.push({ kind: 'command', id: 'push', label: 'Push' })
      out.push({ kind: 'command', id: 'publish', label: 'Publish repository' })
      out.push({ kind: 'note', id: 'git:changes', label: gitChangesLabel(git) })
    } else {
      out.push({ kind: 'command', id: 'initGit', label: 'Initialize Git' })
    }
  }
  return out
}
