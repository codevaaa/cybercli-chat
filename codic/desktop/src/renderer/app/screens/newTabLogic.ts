// New-tab in-app browser model (inventory D): omnibox parsing and the Tools grid. Pure, unit-tested.
import type { PanelTab } from '../panels/WorkspacePanel'

/** Where a Tools-grid tile leads: an in-app route, a workspace panel, or the account device list. */
export type ToolTarget =
  | { kind: 'route'; hash: string }
  | { kind: 'panel'; panel: PanelTab }
  | { kind: 'device' }

export interface NewTabTool { id: string; label: string; hint: string; target: ToolTarget }

/** The six tiles, wired to the routes/panels that already exist. Device uses the signed-in account. */
export const NEW_TAB_TOOLS: readonly NewTabTool[] = [
  { id: 'files', label: 'Files', hint: 'Browse project files', target: { kind: 'panel', panel: 'files' } },
  { id: 'new-chat', label: 'New chat', hint: 'Start a chat', target: { kind: 'route', hash: '#/new' } },
  { id: 'terminal', label: 'Terminal', hint: 'Open a terminal', target: { kind: 'panel', panel: 'terminal' } },
  { id: 'changes', label: 'Changes', hint: 'Review the working diff', target: { kind: 'panel', panel: 'review' } },
  { id: 'pull-requests', label: 'Pull requests', hint: 'GitHub pull requests', target: { kind: 'route', hash: '#/pull-requests' } },
  { id: 'device', label: 'Device', hint: 'Manage registered devices', target: { kind: 'device' } },
]

export interface OmniboxResult { kind: 'url' | 'search'; url: string }

/** Default search seam for queries that are not addresses. */
export const OMNIBOX_SEARCH_PREFIX = 'https://duckduckgo.com/?q='

/** Turn an omnibox entry into either a navigable URL or a search URL. Returns null for blank input. */
export function normalizeOmniboxInput(raw: string, searchPrefix = OMNIBOX_SEARCH_PREFIX): OmniboxResult | null {
  const text = raw.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) return { kind: 'url', url: text }
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/\S*)?$/i.test(text)) return {kind:'url',url:'http://' + text}
  const host = /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text)
  if (host && !/\s/.test(text)) return { kind: 'url', url: `https://${text}` }
  return { kind: 'search', url: `${searchPrefix}${encodeURIComponent(text)}` }
}
