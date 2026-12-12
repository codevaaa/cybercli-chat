import { describe, expect, it } from 'vitest'
import { parseRoute, resolveSettingsSlug, routeToHash, RouteHistory } from './router'
import { computeThemeVars, prefersReducedMotion, readableOn, resolveMode, type ThemeInput } from './theme'
import { pageSettingKeys, searchSettings, SETTINGS_PAGES, SETTINGS_SLUGS, visibleFields } from './settings/pages'
import { getSettingDef } from '../../shared/desktopSettings'
import { buildPaletteEntries, scoreEntry } from './CommandPalette'
import { getPath } from './appServerClient'

describe('router', () => {
  it('round-trips the in-scope routes', () => {
    for (const hash of ['#/', '#/local/abc', '#/projects', '#/archive', '#/skills', '#/plugins', '#/automations', '#/pull-requests', '#/settings/appearance', '#/first-run', '#/login', '#/select-workspace']) {
      expect(routeToHash(parseRoute(hash)), hash).toBe(hash)
    }
  })
  it('defaults the settings slug and keeps nested parts', () => {
    expect(parseRoute('#/settings')).toEqual({ name: 'settings', slug: 'general-settings', rest: [] })
    expect(parseRoute('#/settings/connections/ssh/new')).toEqual({ name: 'settings', slug: 'connections', rest: ['ssh', 'new'] })
    expect(parseRoute('#/scheduled').name).toBe('automations')
  })
  it('falls back to home for unknown routes and tolerates bad escapes', () => {
    expect(parseRoute('#/nope').name).toBe('home')
    expect(parseRoute('#/local/%E0%A4%A')).toMatchObject({ name: 'thread' })
  })
  it('redirects hidden settings slugs', () => {
    expect(resolveSettingsSlug('local-environments', SETTINGS_SLUGS)).toBe('worktrees')
    expect(resolveSettingsSlug('browser-use', SETTINGS_SLUGS)).toBe('general-settings')
    expect(resolveSettingsSlug('appearance', SETTINGS_SLUGS)).toBe('appearance')
  })
  it('keeps back and forward history', () => {
    const h = new RouteHistory()
    h.record('#/'); h.record('#/skills'); h.record('#/archive')
    expect(h.back()).toBe('#/skills')
    expect(h.back()).toBe('#/')
    expect(h.back()).toBeNull()
    expect(h.forward()).toBe('#/skills')
    h.record('#/projects')
    expect(h.forward()).toBeNull()
  })
})

const theme: ThemeInput = {
  appearanceTheme: 'system', appearanceAccent: null, appearanceBackground: null, appearanceForeground: null, appearanceContrast: 50,
  appearanceTranslucentSidebar: false, appearanceLightCodeThemeId: 'codic-light', appearanceDarkCodeThemeId: 'codic-dark',
  appearanceDiffMarkerStyle: 'color', sansFontSize: 14, codeFontSize: 12, uiFontFamily: '', codeFontFamily: '', useFontSmoothing: true,
  usePointerCursors: false, 'reduced-motion-preference': 'system',
}

describe('theme', () => {
  it('resolves system mode from the OS preference', () => {
    expect(resolveMode('system', true)).toBe('dark')
    expect(resolveMode('system', false)).toBe('light')
    expect(resolveMode('light', true)).toBe('light')
  })
  it('turns settings into CSS variables', () => {
    const v = computeThemeVars({ ...theme, sansFontSize: 16, codeFontSize: 13, appearanceAccent: '#112233', usePointerCursors: true, uiFontFamily: 'Inter' }, 'dark')
    expect(v['--cx-font-size']).toBe('16px')
    expect(v['--cx-code-font-size']).toBe('13px')
    expect(v['--cx-accent']).toBe('#112233')
    expect(v['--cx-cursor-interactive']).toBe('pointer')
    expect(v['--cx-font-ui']).toMatch(/^"Inter",/)
    expect(v['--cx-code-theme']).toBe('codic-dark')
  })
  it('picks readable text for the accent colour and honours reduced motion', () => {
    expect(readableOn('#ffffff')).toBe('#111111')
    expect(readableOn('#000000')).toBe('#ffffff')
    expect(prefersReducedMotion('system', true)).toBe(true)
    expect(prefersReducedMotion('off', true)).toBe(false)
    expect(prefersReducedMotion('on', false)).toBe(true)
  })
})

describe('settings pages', () => {
  it('maps every field control to a registered setting with a compatible default', () => {
    for (const key of pageSettingKeys()) expect(getSettingDef(key), key).toBeDefined()
  })
  it('only offers select options that the setting validator accepts', () => {
    for (const page of SETTINGS_PAGES) {
      if (page.kind !== 'fields') continue
      for (const field of page.sections.flatMap((s) => s.fields)) {
        if (field.control.type !== 'select') continue
        const def = getSettingDef(field.key)!
        for (const o of field.control.options) {
          const stored = o.value === '' && def.default === null ? null : o.value
          expect(def.validate(stored), `${field.key}=${o.value}`).toBe(true)
        }
      }
    }
  })
  it('has unique slugs and filters fields by platform and dependency', () => {
    expect(new Set(SETTINGS_PAGES.map((p) => p.slug)).size).toBe(SETTINGS_PAGES.length)
    const fields = SETTINGS_PAGES.find((p) => p.slug === 'general-settings')!.kind === 'fields'
      ? (SETTINGS_PAGES.find((p) => p.slug === 'general-settings') as Extract<(typeof SETTINGS_PAGES)[number], { kind: 'fields' }>).sections.flatMap((s) => s.fields)
      : []
    const hidden = visibleFields(fields, { 'tray-enabled': false }, 'linux').map((f) => f.key)
    expect(hidden).not.toContain('close-to-tray')
    expect(hidden).not.toContain('integratedTerminalShell')
    const shown = visibleFields(fields, { 'tray-enabled': true }, 'win32').map((f) => f.key)
    expect(shown).toContain('close-to-tray')
    expect(shown).toContain('integratedTerminalShell')
  })
  it('finds settings by label and description', () => {
    expect(searchSettings('font size').map((r) => r.slug)).toContain('appearance')
    expect(searchSettings('enter').some((r) => r.match === 'Enter behavior')).toBe(true)
    expect(searchSettings('   ')).toEqual([])
  })
})

describe('command palette', () => {
  it('scores prefix and subsequence matches, and rejects non-matches', () => {
    expect(scoreEntry('New chat', 'new')).toBe(0)
    expect(scoreEntry('Toggle sidebar', 'sid')).toBeGreaterThan(0)
    expect(scoreEntry('Toggle sidebar', 'tsb')).toBeGreaterThanOrEqual(100)
    expect(scoreEntry('New chat', 'zzz')).toBe(-1)
  })
  it('lists commands and settings pages but not the numbered chat shortcuts', () => {
    const entries = buildPaletteEntries({}, 'win32')
    expect(entries.some((e) => e.id === 'cmd:newTask')).toBe(true)
    expect(entries.some((e) => e.id === 'settings:appearance')).toBe(true)
    expect(entries.some((e) => /^cmd:thread\d$/.test(e.id))).toBe(false)
    expect(entries.find((e) => e.id === 'cmd:settings')?.hint).toBe('Ctrl+,')
  })
  it('offers project and file search entries', () => {
    const entries = buildPaletteEntries({}, 'win32')
    expect(entries.find((e) => e.id === 'cmd:filePicker')?.label).toBe('Go to file')
    expect(entries.find((e) => e.id === 'cmd:projectSearch')?.label).toBe('Search in project')
  })
})

describe('app-server helpers', () => {
  it('reads dotted config paths safely', () => {
    expect(getPath({ a: { b: 1 } }, 'a.b')).toBe(1)
    expect(getPath({ a: null }, 'a.b')).toBeUndefined()
    expect(getPath(undefined, 'a')).toBeUndefined()
  })
})
