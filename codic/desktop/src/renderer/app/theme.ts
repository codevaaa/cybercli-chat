// Pure theme computation plus a DOM applier. Driven by the desktop settings (Appearance page).

export type ResolvedMode = 'light' | 'dark'

export interface ThemeInput {
  appearanceTheme: 'system' | 'light' | 'dark'
  appearanceAccent: string | null
  appearanceBackground: string | null
  appearanceForeground: string | null
  appearanceContrast: number
  appearanceTranslucentSidebar: boolean
  appearanceLightCodeThemeId: string
  appearanceDarkCodeThemeId: string
  appearanceDiffMarkerStyle: 'color' | 'symbols'
  sansFontSize: number
  codeFontSize: number
  uiFontFamily: string
  codeFontFamily: string
  useFontSmoothing: boolean
  usePointerCursors: boolean
  'reduced-motion-preference': 'system' | 'on' | 'off'
}

export function resolveMode(theme: ThemeInput['appearanceTheme'], systemDark: boolean): ResolvedMode {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
}

const hexToRgb = (hex: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Readable text colour for a background, by relative luminance. */
export function readableOn(hex: string): string {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#ffffff'
  const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? '#111111' : '#ffffff'
}

const BASE = {
  dark: { bg: '#151515', fg: '#f3f3f3', accent: '#9651f6' },
  light: { bg: '#ffffff', fg: '#1c1c1a', accent: '#c4603f' },
}

const fontStack = (family: string, fallback: string) => (family.trim() ? `${JSON.stringify(family.trim().slice(0, 120))}, ${fallback}` : fallback)

/** CSS custom properties for the active settings. Contrast 0-100 (50 neutral) scales border and muted-text strength. */
export function computeThemeVars(input: ThemeInput, mode: ResolvedMode): Record<string, string> {
  const base = BASE[mode]
  const bg = input.appearanceBackground ?? base.bg
  const fg = input.appearanceForeground ?? base.fg
  const accent = input.appearanceAccent ?? base.accent
  const contrast = Math.min(100, Math.max(0, input.appearanceContrast)) / 100
  const borderAlpha = (0.04 + contrast * 0.15).toFixed(3)
  const mutedAlpha = (0.5 + contrast * 0.3).toFixed(3)
  const codeTheme = mode === 'dark' ? input.appearanceDarkCodeThemeId : input.appearanceLightCodeThemeId
  const rgb = hexToRgb(fg) ?? [236, 236, 234]
  return {
    '--cx-bg': bg,
    '--cx-fg': fg,
    '--cx-accent': accent,
    '--cx-accent-fg': readableOn(accent),
    '--cx-border': `rgba(${rgb.join(',')}, ${borderAlpha})`,
    '--cx-muted': `rgba(${rgb.join(',')}, ${mutedAlpha})`,
    '--cx-surface': `color-mix(in srgb, ${fg} 5%, ${bg})`,
    '--cx-surface-2': `color-mix(in srgb, ${fg} 9%, ${bg})`,
    '--cx-sidebar-bg': input.appearanceTranslucentSidebar ? `color-mix(in srgb, ${bg} 82%, transparent)` : `color-mix(in srgb, ${fg} ${mode === 'light' ? 4 : 7}%, ${bg})`,
    '--cx-font-size': `${input.sansFontSize}px`,
    '--cx-code-font-size': `${input.codeFontSize}px`,
    '--cx-font-ui': fontStack(input.uiFontFamily, 'system-ui, -apple-system, "Segoe UI", sans-serif'),
    '--cx-font-code': fontStack(input.codeFontFamily, 'ui-monospace, "Cascadia Code", Consolas, monospace'),
    '--cx-cursor-interactive': input.usePointerCursors ? 'pointer' : 'default',
    '--cx-code-theme': codeTheme,
    '--cx-diff-add': mode === 'dark' ? '#3fb950' : '#1a7f37',
    '--cx-diff-del': mode === 'dark' ? '#f85149' : '#cf222e',
  }
}

export function prefersReducedMotion(pref: ThemeInput['reduced-motion-preference'], systemReduced: boolean): boolean {
  return pref === 'on' || (pref === 'system' && systemReduced)
}

/** Applies the theme to the document element. Safe to call repeatedly. */
export function applyTheme(doc: Document, input: ThemeInput, systemDark: boolean, systemReducedMotion: boolean): ResolvedMode {
  const mode = resolveMode(input.appearanceTheme, systemDark)
  const root = doc.documentElement
  for (const [k, v] of Object.entries(computeThemeVars(input, mode))) root.style.setProperty(k, v)
  root.dataset.cxTheme = mode
  root.dataset.cxDiffMarkers = input.appearanceDiffMarkerStyle
  root.dataset.cxReducedMotion = prefersReducedMotion(input['reduced-motion-preference'], systemReducedMotion) ? 'true' : 'false'
  root.dataset.cxPointer = input.usePointerCursors ? 'true' : 'false'
  root.style.setProperty('-webkit-font-smoothing', input.useFontSmoothing ? 'antialiased' : 'auto')
  root.style.colorScheme = mode
  return mode
}
