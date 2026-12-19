import { describe, expect, it } from 'vitest'
import { SETTINGS_GROUPS, SETTINGS_PAGES, SETTINGS_SLUGS, searchSettings } from './pages'
import { resolveSettingsSlug } from '../router'
import { CODIC_THEMES, isHexColor, themeSwatches } from './appearanceThemes'

// Flattened nav order exactly as SettingsPage renders it: groups in order, pages filtered per group.
const flattenedNav = () => SETTINGS_GROUPS.flatMap((g) => SETTINGS_PAGES.filter((p) => p.group === g).map((p) => p.slug))

describe('settings nav order', () => {
  it('places every Integrations page before Debug and About (fixes the menu-order defect)', () => {
    const order = flattenedNav()
    const debug = order.indexOf('debug')
    const about = order.indexOf('about')
    expect(debug).toBeGreaterThan(-1)
    expect(about).toBeGreaterThan(-1)
    const integrations = SETTINGS_PAGES.filter((p) => p.group === 'Integrations').map((p) => p.slug)
    expect(integrations.length).toBeGreaterThan(0)
    for (const slug of integrations) {
      expect(order.indexOf(slug), slug).toBeGreaterThan(-1)
      expect(order.indexOf(slug), `${slug} precedes Debug`).toBeLessThan(debug)
      expect(order.indexOf(slug), `${slug} precedes About`).toBeLessThan(about)
    }
    expect([...order].slice(-2).sort(), 'Debug and About are last').toEqual(['about', 'debug'])
  })
})

// Inventory E (settings sections) mapped to their Codic slugs.
const INVENTORY_E: Array<[string, string]> = [
  ['General', 'general-settings'], ['Project', 'project'], ['Appearance', 'appearance'], ['Keybindings', 'keyboard-shortcuts'],
  ['SnapShots', 'snapshots'], ['Providers', 'gateways'], ['Integrations', 'integrations'], ['Plugins', 'plugins-settings'],
  ['Scheduled Tasks', 'scheduled-tasks'], ['Source Control', 'git-settings'], ['Storage', 'storage'], ['Connections', 'connections'], ['Archive', 'archived-chats'],
]

describe('inventory-E reachability', () => {
  it('exposes every inventory-E page with a navigable slug inside a rendered group', () => {
    for (const [label, slug] of INVENTORY_E) {
      const page = SETTINGS_PAGES.find((p) => p.slug === slug)
      expect(page, `${label} (${slug}) exists`).toBeDefined()
      expect(resolveSettingsSlug(slug, SETTINGS_SLUGS), `${slug} is navigable`).toBe(slug)
      expect(SETTINGS_GROUPS as readonly string[], `${slug} group is rendered`).toContain(page!.group)
    }
  })
  it('uses the reference section labels', () => {
    const labels = new Set(SETTINGS_PAGES.map((p) => p.label))
    for (const [label] of INVENTORY_E) expect(labels, label).toContain(label)
  })
})

describe('appearance theme presets', () => {
  it('render real, distinct, non-grey swatch colours (fixes the grey-swatch defect)', () => {
    expect(CODIC_THEMES.length).toBeGreaterThanOrEqual(6)
    for (const theme of CODIC_THEMES) {
      for (const color of themeSwatches(theme)) {
        expect(isHexColor(color), `${theme.id} ${color} is a real colour`).toBe(true)
        expect(color.toLowerCase(), `${theme.id} is not the grey placeholder`).not.toBe('#808080')
      }
    }
    const accents = CODIC_THEMES.map((t) => t.accent.toLowerCase())
    expect(new Set(accents).size, 'accents are distinct').toBe(accents.length)
  })
})

describe('settings search', () => {
  it('finds the device preview switch by lock screen privacy wording', () => {
    expect(searchSettings('lock screen')).toContainEqual({ slug: 'notifications', label: 'Notifications', match: 'Prompt previews on this device' })
  })

  it('still finds typography settings on the Appearance page after it became a special page', () => {
    expect(searchSettings('font size').map((r) => r.slug)).toContain('appearance')
    expect(searchSettings('enter').some((r) => r.match === 'Enter behavior')).toBe(true)
    expect(searchSettings('   ')).toEqual([])
  })
})
