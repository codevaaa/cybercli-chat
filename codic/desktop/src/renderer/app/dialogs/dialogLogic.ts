// Per-project actions (named shell commands) stored as JSON in the `project-actions` setting.
export interface ProjectAction { id: string; name: string; command: string }
export const MAX_ACTIONS = 12
export function parseActions(raw: string | undefined): ProjectAction[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw) as unknown
    if (!Array.isArray(v)) return []
    return v.filter((a): a is ProjectAction => !!a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.command === 'string').slice(0, MAX_ACTIONS)
  } catch { return [] }
}
export const serializeActions = (actions: ProjectAction[]): string => JSON.stringify(actions.slice(0, MAX_ACTIONS))
export function validateAction(name: string, command: string): string | null {
  if (!name.trim()) return 'Give the action a name.'
  if (name.trim().length > 40) return 'Use 40 characters or fewer for the name.'
  if (!command.trim()) return 'Enter the command to run.'
  if (command.length > 1000) return 'The command is too long.'
  return null
}
export function upsertAction(actions: ProjectAction[], action: ProjectAction): ProjectAction[] {
  const i = actions.findIndex((a) => a.id === action.id)
  return i >= 0 ? actions.map((a, n) => (n === i ? action : a)) : [...actions, action].slice(0, MAX_ACTIONS)
}
export const removeAction = (actions: ProjectAction[], id: string): ProjectAction[] => actions.filter((a) => a.id !== id)
// Pull request links: any https URL that looks like a pull or merge request on a known host layout.
export interface PullRequestLink { url: string; host: string; label: string }
export function parsePullRequestUrl(input: string): PullRequestLink | null {
  let u: URL
  try { u = new URL(input.trim()) } catch { return null }
  if (u.protocol !== 'https:' || u.username || u.password) return null
  const m = /^\/(.+?)\/(?:-\/)?(pull|pulls|merge_requests|pull-requests)\/(\d+)/.exec(u.pathname)
  if (!m) return null
  return { url: `${u.origin}${m[0]}`, host: u.hostname, label: `${m[1]} #${m[3]}` }
}
export const PROJECT_ICON_CHOICES: ReadonlyArray<{ id: string; label: string; color: string }> = [
  { id: 'ember', label: 'Ember', color: '#e5603a' }, { id: 'amber', label: 'Amber', color: '#d9a21b' },
  { id: 'moss', label: 'Moss', color: '#5a9a52' }, { id: 'teal', label: 'Teal', color: '#2a9d8f' },
  { id: 'sky', label: 'Sky', color: '#3b8ed6' }, { id: 'indigo', label: 'Indigo', color: '#5b5fd1' },
  { id: 'violet', label: 'Violet', color: '#8e5bd1' }, { id: 'rose', label: 'Rose', color: '#d1507c' },
  { id: 'slate', label: 'Slate', color: '#6b7683' },
]
export const projectIconColor = (id: string | undefined): string => PROJECT_ICON_CHOICES.find((c) => c.id === id)?.color ?? PROJECT_ICON_CHOICES[8].color
/** Case-insensitive subsequence match used by the file picker; consecutive and basename hits rank higher. */
export function fuzzyScore(path: string, query: string): number {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const p = path.toLowerCase()
  const base = p.slice(p.lastIndexOf('/') + 1)
  if (base.includes(q)) return 1000 - base.indexOf(q) - path.length / 100
  if (p.includes(q)) return 500 - p.indexOf(q) - path.length / 100
  let at = 0, run = 0, best = 0, score = 0
  for (const ch of q) {
    const found = p.indexOf(ch, at)
    if (found < 0) return 0
    run = found === at ? run + 1 : 0
    best = Math.max(best, run)
    score += 1
    at = found + 1
  }
  return score + best * 3 - path.length / 1000
}
export function rankFiles(files: string[], query: string, limit = 50): string[] {
  return files.map((f) => [f, fuzzyScore(f, query)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([f]) => f)
}
