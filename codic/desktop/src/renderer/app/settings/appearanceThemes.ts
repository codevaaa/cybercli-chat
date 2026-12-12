// Appearance theme presets for the Appearance settings page. Pure data + helpers (tested).
// Every name and colour is ORIGINAL to Codic. Swatches render these real colours, never a grey placeholder.

export interface CodicTheme {
  id: string
  name: string
  mode: 'light' | 'dark'
  bg: string
  surface: string
  accent: string
  fg: string
  /** True for user-created themes stored in the appearanceCustomThemes setting. */
  custom?: boolean
}

const HEX = /^#[0-9a-fA-F]{6}$/
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v)

/** Built-in Codic palettes. The first two are the neutral defaults; the rest are distinct accent themes. */
export const CODIC_THEMES: readonly CodicTheme[] = [
  { id: 'codic-dark', name: 'Codic Dark', mode: 'dark', bg: '#10110f', surface: '#1b1c19', accent: '#d97757', fg: '#ececea' },
  { id: 'codic-light', name: 'Codic Light', mode: 'light', bg: '#fafaf8', surface: '#eeeee8', accent: '#c4603f', fg: '#1c1c1a' },
  { id: 'cinder', name: 'Cinder', mode: 'dark', bg: '#161210', surface: '#251b15', accent: '#e8603c', fg: '#f3e9e3' },
  { id: 'harbor', name: 'Harbor', mode: 'dark', bg: '#0e1418', surface: '#17222a', accent: '#4aa3df', fg: '#e4edf2' },
  { id: 'meadow', name: 'Meadow', mode: 'dark', bg: '#0f140f', surface: '#182218', accent: '#5bbf7a', fg: '#e8f0e6' },
  { id: 'amethyst', name: 'Amethyst', mode: 'dark', bg: '#13101a', surface: '#201a2c', accent: '#a785e6', fg: '#ece6f5' },
  { id: 'marigold', name: 'Marigold', mode: 'dark', bg: '#15130b', surface: '#221f12', accent: '#e3b341', fg: '#f1ecdc' },
  { id: 'sandstone', name: 'Sandstone', mode: 'light', bg: '#f7f3ec', surface: '#ede4d6', accent: '#b5722b', fg: '#2a241c' },
  { id: 'frost', name: 'Frost', mode: 'light', bg: '#f3f6f9', surface: '#e3ebf2', accent: '#2f7fb0', fg: '#1b2730' },
  { id: 'graphite', name: 'Graphite', mode: 'dark', bg: '#121315', surface: '#1e2024', accent: '#8fb3d9', fg: '#e6e9ee' },
]

/** The swatch colours shown on a theme card, in display order. */
export const themeSwatches = (t: CodicTheme): string[] => [t.bg, t.surface, t.accent, t.fg]

export function serializeCustomTheme(t: CodicTheme): string {
  return JSON.stringify({ name: t.name, mode: t.mode, bg: t.bg, surface: t.surface, accent: t.accent, fg: t.fg })
}

/** Reads a stored custom theme (a JSON string). Returns null when any required colour is missing or invalid. */
export function parseCustomTheme(id: string, raw: unknown): CodicTheme | null {
  let value: unknown = raw
  if (typeof raw === 'string') { try { value = JSON.parse(raw) } catch { return null } }
  if (!value || typeof value !== 'object') return null
  const o = value as Record<string, unknown>
  const accent = isHexColor(o.accent) ? o.accent : null
  const bg = isHexColor(o.bg) ? o.bg : null
  const fg = isHexColor(o.fg) ? o.fg : null
  if (!accent || !bg || !fg) return null
  const mode: 'light' | 'dark' = o.mode === 'light' ? 'light' : 'dark'
  const surface = isHexColor(o.surface) ? o.surface : bg
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 60) : id
  return { id, name, mode, bg, surface, accent, fg, custom: true }
}

/** All valid custom themes from the stored record (id -> JSON string). */
export function customThemesFrom(record: unknown): CodicTheme[] {
  if (!record || typeof record !== 'object') return []
  const out: CodicTheme[] = []
  for (const [id, raw] of Object.entries(record as Record<string, unknown>)) {
    const theme = parseCustomTheme(id, raw)
    if (theme) out.push(theme)
  }
  return out
}

/** A URL/record-safe id derived from a theme name, with a fallback when empty. */
export function themeIdFromName(name: string): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
  return slug ? `custom-${slug}` : `custom-${Date.now()}`
}
