import type { WorkspaceInfo } from '../../../shared/contracts'

// Local, non-destructive project organisation kept in desktop settings (keyed by project path):
// a display-name override, a pinned set, and an archived (hidden) set. Nothing here touches disk.

export interface ProjectRow extends WorkspaceInfo { displayName: string; pinned: boolean }

export interface ProjectMetadata {
  names: Record<string, string>
  pinned: string[]
  archived: string[]
}

export const projectDisplayName = (names: Record<string, string>, path: string, fallback: string): string => {
  const chosen = names[path]?.trim()
  return chosen ? chosen : fallback
}

/** Split projects into the visible list (pinned first, then alphabetical) and the archived list. */
export function arrangeProjects(projects: WorkspaceInfo[], meta: ProjectMetadata): { active: ProjectRow[]; archived: ProjectRow[] } {
  const pinnedSet = new Set(meta.pinned)
  const archivedSet = new Set(meta.archived)
  const decorate = (p: WorkspaceInfo): ProjectRow => ({ ...p, displayName: projectDisplayName(meta.names, p.path, p.name), pinned: pinnedSet.has(p.path) })
  const active: ProjectRow[] = []
  const archived: ProjectRow[] = []
  for (const p of projects) (archivedSet.has(p.path) ? archived : active).push(decorate(p))
  active.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.displayName.localeCompare(b.displayName))
  archived.sort((a, b) => a.displayName.localeCompare(b.displayName))
  return { active, archived }
}

export interface ProjectMenuItem { id: 'rename' | 'pin' | 'archive' | 'delete'; label: string; danger?: boolean }
export function projectMenuItems(pinned: boolean, archived: boolean): ProjectMenuItem[] {
  return [
    { id: 'rename', label: 'Rename' },
    { id: 'pin', label: pinned ? 'Unpin' : 'Pin' },
    { id: 'archive', label: archived ? 'Unarchive' : 'Archive' },
    { id: 'delete', label: 'Delete', danger: true },
  ]
}

export const togglePath = (list: string[], path: string): string[] =>
  list.includes(path) ? list.filter((p) => p !== path) : [...list, path]
