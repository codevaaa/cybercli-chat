// Workspace tab bar state: tabs, one optional split pair, and a stack of closed tabs. Pure, unit-tested.
export interface WorkspaceTab { id: string; hash: string; title: string }
export interface TabsState {
  tabs: WorkspaceTab[]
  activeId: string | null
  /** Tab ids shown side by side. The active tab is always one of them while a split exists. */
  split: [string, string] | null
  closed: WorkspaceTab[]
}
export const MAX_CLOSED_TABS = 20
export const initialTabs = (): TabsState => ({ tabs: [], activeId: null, split: null, closed: [] })
let counter = 0
export const newTabId = (): string => `tab-${Date.now().toString(36)}-${(counter++).toString(36)}`
const tabFor = (hash: string, title: string, id?: string): WorkspaceTab => ({ id: id ?? newTabId(), hash, title })
function dropSplitIfBroken(s: TabsState): TabsState {
  if (!s.split) return s
  const ids = new Set(s.tabs.map((t) => t.id))
  return s.split.every((id) => ids.has(id)) ? s : { ...s, split: null }
}
/** Show `hash` in the active tab, or create the first tab. Navigation inside a tab replaces its route. */
export function navigateActive(s: TabsState, hash: string, title: string): TabsState {
  if (!s.activeId) { const t = tabFor(hash, title); return { ...s, tabs: [t], activeId: t.id } }
  if (s.tabs.some(t => t.id === s.activeId && t.hash === hash)) return s
  const existing = s.tabs.find((t) => t.hash === hash && t.id !== s.activeId)
  if (existing) return activateTab(s, existing.id)
  return { ...s, tabs: s.tabs.map((t) => (t.id === s.activeId ? { ...t, hash, title } : t)) }
}
export function openTab(s: TabsState, hash = '#/new-tab', title = 'New tab'): TabsState {
  const t = tabFor(hash, title)
  return { ...s, tabs: [...s.tabs, t], activeId: t.id, split: null }
}
/** Keep this exact draft or conversation on the left. Never reuse an unrelated browser. */
export function browseBesideChat(s: TabsState): TabsState {
  const chat = s.tabs.find(t => t.id === s.activeId)
  if (!chat || !isChatTab(chat)) return s
  const next = openTab(s)
  return { ...next, split:[chat.id, next.activeId!] }
}
export const isChatTab = (t: WorkspaceTab) => t.hash === '#/new' || t.hash.startsWith('#/local/')
export function activateTab(s: TabsState, id: string): TabsState {
  return s.tabs.some((t) => t.id === id) ? { ...s, activeId: id, split: s.split?.includes(id) ? s.split : null } : s
}
export function activateByIndex(s: TabsState, index: number): TabsState {
  const t = s.tabs[index]
  return t ? activateTab(s, t.id) : s
}
export function stepTab(s: TabsState, direction: 1 | -1): TabsState {
  if (s.tabs.length < 2 || !s.activeId) return s
  const i = s.tabs.findIndex((t) => t.id === s.activeId)
  return activateTab(s, s.tabs[(i + direction + s.tabs.length) % s.tabs.length].id)
}
function removeTabs(s: TabsState, ids: Set<string>): TabsState {
  if (!ids.size) return s
  const removed = s.tabs.filter((t) => ids.has(t.id))
  const tabs = s.tabs.filter((t) => !ids.has(t.id))
  let activeId = s.activeId
  if (activeId && ids.has(activeId)) {
    const oldIndex = s.tabs.findIndex((t) => t.id === activeId)
    activeId = (tabs[Math.min(oldIndex, tabs.length - 1)] ?? null)?.id ?? null
  }
  const closed = [...removed.reverse(), ...s.closed].slice(0, MAX_CLOSED_TABS)
  return dropSplitIfBroken({ ...s, tabs, activeId, closed })
}
export const closeTab = (s: TabsState, id: string): TabsState => removeTabs(s, new Set([id]))
export function closeOtherTabs(s: TabsState, id: string): TabsState {
  if (!s.tabs.some((t) => t.id === id)) return s
  return { ...removeTabs(s, new Set(s.tabs.filter((t) => t.id !== id).map((t) => t.id))), activeId: id }
}
export function closeTabsToRight(s: TabsState, id: string): TabsState {
  const i = s.tabs.findIndex((t) => t.id === id)
  if (i < 0) return s
  const next = removeTabs(s, new Set(s.tabs.slice(i + 1).map((t) => t.id)))
  return next.activeId && next.tabs.some((t) => t.id === next.activeId) ? next : { ...next, activeId: id }
}
/** Restore the most recently closed tab. */
export function reopenClosedTab(s: TabsState): TabsState {
  const [last, ...rest] = s.closed
  if (!last) return s
  return { ...s, tabs: [...s.tabs, last], activeId: last.id, closed: rest, split: null }
}
/** Split the active tab with its right neighbour, or with a fresh new-chat tab when it is the only or last one. */
export function splitRight(s: TabsState): TabsState {
  if (!s.activeId) return s
  const i = s.tabs.findIndex((t) => t.id === s.activeId)
  const partner = s.tabs[i + 1]
  if (partner) return { ...s, split: [s.activeId, partner.id] }
  const t = tabFor('#/new', 'New chat')
  return { ...s, tabs: [...s.tabs, t], split: [s.activeId, t.id] }
}
export const unsplit = (s: TabsState): TabsState => ({ ...s, split: null })
export const removeFromSplit = (s: TabsState, id: string): TabsState => (s.split?.includes(id) ? { ...s, split: null } : s)
export function retitle(s: TabsState, hash: string, title: string): TabsState {
  return { ...s, tabs: s.tabs.map((t) => (t.hash === hash && t.title !== title ? { ...t, title } : t)) }
}
