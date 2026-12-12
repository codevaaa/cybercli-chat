// Pure model for splitting a terminal tab into side-by-side panes. Unit-tested without the DOM.

export const MAX_PANES = 3

export interface SplitState {
  /** Pane ids, left to right. Each pane owns one live shell session. */
  panes: string[]
  activeId: string
}

export const initialSplit = (id: string): SplitState => ({ panes: [id], activeId: id })

/** Adds a pane to the right, up to MAX_PANES, and focuses it. */
export function splitPane(state: SplitState, newId: string): SplitState {
  if (state.panes.length >= MAX_PANES) return state
  return { panes: [...state.panes, newId], activeId: newId }
}

/** Removes a pane; the last pane cannot be removed. Focus falls back to the right-most remaining pane. */
export function closePane(state: SplitState, id: string): SplitState {
  if (state.panes.length <= 1 || !state.panes.includes(id)) return state
  const panes = state.panes.filter((p) => p !== id)
  return { panes, activeId: state.activeId === id ? panes[panes.length - 1] : state.activeId }
}

export function focusPane(state: SplitState, id: string): SplitState {
  return state.panes.includes(id) && state.activeId !== id ? { ...state, activeId: id } : state
}

export const canSplit = (state: SplitState): boolean => state.panes.length < MAX_PANES
