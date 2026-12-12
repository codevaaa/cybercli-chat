// Responsive layout rules. Pure function so it can be unit-tested. Codex breakpoints could not be
// extracted from the shipped CSS in a verified way (docs section 8), so these are codic design choices.

export const BREAKPOINTS = { wide: 1280, medium: 960, compact: 640 } as const
export const MIN_WINDOW = { width: 480, height: 560 } as const

export type LayoutMode = 'wide' | 'medium' | 'narrow' | 'compact'

export interface LayoutInput {
  width: number
  sidebarOpen: boolean
  panelOpen: boolean
  sidebarWidth?: number
  panelWidth?: number
}

export interface LayoutResult {
  mode: LayoutMode
  /** Sidebar is docked beside the thread. */
  sidebarDocked: boolean
  /** Sidebar is a slide-over drawer above the thread. */
  sidebarDrawer: boolean
  panelDocked: boolean
  /** Panel floats above the thread instead of taking space. */
  panelOverlay: boolean
  /** Settings navigation renders as a top select instead of a column. */
  settingsNavAsSelect: boolean
  /** Composer toolbar wraps onto two rows. */
  composerWraps: boolean
  /** Width left for the thread column. */
  threadWidth: number
  sidebarWidth: number
  panelWidth: number
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function computeLayout(input: LayoutInput): LayoutResult {
  const width = Math.max(0, Math.floor(input.width))
  const mode: LayoutMode = width >= BREAKPOINTS.wide ? 'wide' : width >= BREAKPOINTS.medium ? 'medium' : width >= BREAKPOINTS.compact ? 'narrow' : 'compact'
  const sidebarW = clamp(input.sidebarWidth ?? 280, 200, 520)
  const panelW = clamp(input.panelWidth ?? 460, 280, 900)

  const sidebarDocked = (mode === 'wide' || mode === 'medium') && input.sidebarOpen
  const sidebarDrawer = (mode === 'narrow' || mode === 'compact') && input.sidebarOpen
  const panelDocked = mode === 'wide' && input.panelOpen
  const panelOverlay = mode !== 'wide' && input.panelOpen

  // A docked panel must leave at least 420px for the thread, otherwise it shrinks.
  const usedBySidebar = sidebarDocked ? sidebarW : 0
  const room = width - usedBySidebar
  const panelWidth = panelDocked ? clamp(Math.min(panelW, room - 420), 280, 900) : panelOverlay ? Math.min(panelW, width) : 0
  const threadWidth = Math.max(0, room - (panelDocked ? panelWidth : 0))

  return {
    mode,
    sidebarDocked,
    sidebarDrawer,
    panelDocked,
    panelOverlay,
    settingsNavAsSelect: width < BREAKPOINTS.compact,
    composerWraps: width < BREAKPOINTS.compact,
    threadWidth,
    sidebarWidth: sidebarDocked || sidebarDrawer ? Math.min(sidebarW, width) : 0,
    panelWidth,
  }
}

/** Default open state for the sidebar when the window first loads at a given width. */
export function defaultSidebarOpen(width: number): boolean {
  return width >= BREAKPOINTS.medium
}
