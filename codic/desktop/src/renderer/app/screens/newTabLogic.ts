// New-tab in-app browser model (inventory D): omnibox parsing, a local nav history and the Tools grid. Pure, unit-tested.
import type { PanelTab } from '../panels/WorkspacePanel'

/** Where a Tools-grid tile leads: an in-app route, a workspace panel, or the seamed device stub. */
export type ToolTarget =
  | { kind: 'route'; hash: string }
  | { kind: 'panel'; panel: PanelTab }
  | { kind: 'device' }

export interface NewTabTool { id: string; label: string; hint: string; target: ToolTarget }

/** The six tiles, wired to the routes/panels that already exist. Device has no backing feature yet, so it is a stub. */
export const NEW_TAB_TOOLS: readonly NewTabTool[] = [
  { id: 'files', label: 'Files', hint: 'Browse project files', target: { kind: 'panel', panel: 'files' } },
  { id: 'new-chat', label: 'New chat', hint: 'Start a chat', target: { kind: 'route', hash: '#/new' } },
  { id: 'terminal', label: 'Terminal', hint: 'Open a terminal', target: { kind: 'panel', panel: 'terminal' } },
  { id: 'changes', label: 'Changes', hint: 'Review the working diff', target: { kind: 'panel', panel: 'review' } },
  { id: 'pull-requests', label: 'Pull requests', hint: 'GitHub pull requests', target: { kind: 'route', hash: '#/pull-requests' } },
  { id: 'device', label: 'Device', hint: 'Pair a device', target: { kind: 'device' } },
]

export interface OmniboxResult { kind: 'url' | 'search'; url: string }

/** Default search seam for queries that are not addresses. */
export const OMNIBOX_SEARCH_PREFIX = 'https://duckduckgo.com/?q='

/** Turn an omnibox entry into either a navigable URL or a search URL. Returns null for blank input. */
export function normalizeOmniboxInput(raw: string, searchPrefix = OMNIBOX_SEARCH_PREFIX): OmniboxResult | null {
  const text = raw.trim()
  if (!text) return null
  if (/^https?:\/\//i.test(text)) return { kind: 'url', url: text }
  const host = /^localhost(:\d+)?(\/\S*)?$/i.test(text) || /^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text)
  if (host && !/\s/.test(text)) return { kind: 'url', url: `https://${text}` }
  return { kind: 'search', url: `${searchPrefix}${encodeURIComponent(text)}` }
}

/** Local back/forward history for the preview stub; mirrors how a webview would behave once the IPC exists. */
export interface BrowserNav { entries: string[]; index: number }
export const emptyBrowserNav = (): BrowserNav => ({ entries: [], index: -1 })

export function browserGo(nav: BrowserNav, url: string): BrowserNav {
  const entries = nav.entries.slice(0, nav.index + 1)
  if (entries[entries.length - 1] === url) return { entries, index: entries.length - 1 }
  entries.push(url)
  return { entries, index: entries.length - 1 }
}
export const browserBack = (nav: BrowserNav): BrowserNav => (nav.index > 0 ? { ...nav, index: nav.index - 1 } : nav)
export const browserForward = (nav: BrowserNav): BrowserNav => (nav.index < nav.entries.length - 1 ? { ...nav, index: nav.index + 1 } : nav)
export const browserCurrent = (nav: BrowserNav): string | null => nav.entries[nav.index] ?? null
export const canGoBack = (nav: BrowserNav): boolean => nav.index > 0
export const canGoForward = (nav: BrowserNav): boolean => nav.index < nav.entries.length - 1
