import { describe, expect, it } from 'vitest'
import { acceleratorFromEvent, buildKeymap, COMMANDS, effectiveKeys, findConflicts, getCommand, MENU_OWNED_COMMANDS, normalizeAccelerator, sanitizeOverrides } from './commands.js'
import { assertValidSetting, DESKTOP_SETTINGS, defaultSettings, sanitizeSettings, SettingValidationError } from './desktopSettings.js'
import { BREAKPOINTS, computeLayout, MIN_WINDOW } from './layout.js'
import { matchSlashCommands, parseSlashCommand } from './slashCommands.js'
import { isAllowedAppServerMethod } from './appServerAllowlist.js'

describe('command registry', () => {
  it('has unique ids and every menu-owned command exists', () => {
    const ids = COMMANDS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of MENU_OWNED_COMMANDS) expect(getCommand(id)).toBeDefined()
  })

  it('registers the shell commands added for the new screens', () => {
    for (const id of ['filePicker', 'projectSearch', 'closeTab', 'splitTabRight', 'openInEditor', 'initializeGit', 'openUsage', 'openDownloads', 'openPullRequests', 'buyCredits', 'composer.toggleQueueMode', 'composer.openPermissions']) expect(getCommand(id), id).toBeDefined()
    expect(buildKeymap().map.get('CmdOrCtrl+P')).toBe('filePicker')
  })
  it('has no default keybinding conflicts', () => {
    expect(buildKeymap().conflicts).toEqual([])
  })

  it('normalizes accelerators regardless of modifier order and spelling', () => {
    expect(normalizeAccelerator('Shift+Ctrl+p')).toBe('CmdOrCtrl+Shift+P')
    expect(normalizeAccelerator('Control+`')).toBe('CmdOrCtrl+`')
    expect(normalizeAccelerator('Alt+Esc')).toBe('Alt+Escape')
  })

  it('detects conflicts against overrides and ignores the command itself', () => {
    expect(findConflicts('newTab', 'CmdOrCtrl+N')).toEqual(['newTask'])
    expect(findConflicts('newTask', 'CmdOrCtrl+N')).toEqual([])
    expect(findConflicts('newTab', 'CmdOrCtrl+N', { newTask: [] })).toEqual([])
  })

  it('applies overrides and treats an empty array as unbound', () => {
    const cmd = getCommand('toggleSidebar')!
    expect(effectiveKeys(cmd, {})).toContain('CmdOrCtrl+B')
    expect(effectiveKeys(cmd, { toggleSidebar: [] })).toEqual([])
    expect(effectiveKeys(cmd, { toggleSidebar: ['Alt+B'] })).toEqual(['Alt+B'])
  })

  it('sanitizes stored overrides', () => {
    expect(sanitizeOverrides({ newTask: ['Ctrl+9'], nope: ['A'], settings: 'x' })).toEqual({ newTask: ['Ctrl+9'] })
    expect(sanitizeOverrides(null)).toEqual({})
  })

  it('maps key events to accelerators and ignores bare modifiers', () => {
    expect(acceleratorFromEvent({ key: 'p', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }, 'win32')).toBe('CmdOrCtrl+Shift+P')
    expect(acceleratorFromEvent({ key: 'Control', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('')
    expect(acceleratorFromEvent({ key: 'p', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, 'darwin')).toBe('CmdOrCtrl+P')
  })
})

describe('desktop settings registry', () => {
  it('has unique keys whose defaults pass their own validator', () => {
    const keys = DESKTOP_SETTINGS.map((s) => s.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const s of DESKTOP_SETTINGS) expect(s.validate(s.default), s.key).toBe(true)
  })

  it('uses the Codex defaults documented in the reverse-engineering notes', () => {
    const d = defaultSettings()
    expect(d['sansFontSize']).toBe(14)
    expect(d['codeFontSize']).toBe(12)
    expect(d['followUpQueueMode']).toBe('steer')
    expect(d['composerEnterBehavior']).toBe('enter')
    expect(d['confirm-before-close']).toBe('keyboardOnly')
    expect(d['git-branch-prefix']).toBe('codex/')
    expect(d['git-pr-poll-interval-seconds']).toBe(15)
    expect(d['git-create-pull-request-as-draft']).toBe(true)
  })

  it('rejects unknown keys and invalid values', () => {
    expect(() => assertValidSetting('nope', 1)).toThrow(SettingValidationError)
    expect(() => assertValidSetting('sansFontSize', 99)).toThrow(SettingValidationError)
    expect(() => assertValidSetting('git-pr-poll-interval-seconds', 14)).toThrow(SettingValidationError)
    expect(() => assertValidSetting('appearanceAccent', 'red')).toThrow(SettingValidationError)
    expect(() => assertValidSetting('appearanceAccent', '#aabbcc')).not.toThrow()
  })

  it('sanitizes stored values by dropping invalid and unknown entries', () => {
    const s = sanitizeSettings({ sansFontSize: 16, codeFontSize: 'big', unknown: 1, appearanceTheme: 'dark' })
    expect(s['sansFontSize']).toBe(16)
    expect(s['codeFontSize']).toBe(12)
    expect(s['appearanceTheme']).toBe('dark')
    expect('unknown' in s).toBe(false)
  })
})

describe('responsive layout', () => {
  const base = { sidebarOpen: true, panelOpen: true }
  it('docks sidebar and panel at wide widths', () => {
    const l = computeLayout({ ...base, width: BREAKPOINTS.wide })
    expect(l.mode).toBe('wide')
    expect(l.sidebarDocked && l.panelDocked).toBe(true)
    expect(l.threadWidth).toBeGreaterThanOrEqual(420)
  })
  it('turns the panel into an overlay between 960 and 1279', () => {
    const l = computeLayout({ ...base, width: 1100 })
    expect(l.sidebarDocked).toBe(true)
    expect(l.panelDocked).toBe(false)
    expect(l.panelOverlay).toBe(true)
  })
  it('turns the sidebar into a drawer below 960 and wraps the composer below 640', () => {
    const narrow = computeLayout({ ...base, width: 800 })
    expect(narrow.sidebarDrawer).toBe(true)
    expect(narrow.sidebarDocked).toBe(false)
    expect(narrow.composerWraps).toBe(false)
    const compact = computeLayout({ ...base, width: 500 })
    expect(compact.composerWraps).toBe(true)
    expect(compact.settingsNavAsSelect).toBe(true)
  })
  it('never uses more width than the window at any width down to the minimum', () => {
    for (let width = MIN_WINDOW.width; width <= 1700; width += 20) {
      for (const sidebarOpen of [true, false]) for (const panelOpen of [true, false]) {
        const l = computeLayout({ width, sidebarOpen, panelOpen })
        const docked = (l.sidebarDocked ? l.sidebarWidth : 0) + (l.panelDocked ? l.panelWidth : 0) + l.threadWidth
        expect(docked, `${width}`).toBeLessThanOrEqual(width)
        expect(l.panelWidth).toBeLessThanOrEqual(Math.max(width, 0))
      }
    }
  })
})

describe('slash commands', () => {
  it('parses known commands with arguments and rejects unknown ones', () => {
    expect(parseSlashCommand('/rename New name')?.command.build('New name')).toEqual({ type: 'rename-thread', name: 'New name' })
    expect(parseSlashCommand('/rename')?.command.build('')).toBeNull()
    expect(parseSlashCommand('/bogus')).toBeNull()
    expect(parseSlashCommand('plain text')).toBeNull()
  })
  it('filters the menu by prefix and hides run-disabled commands while a turn runs', () => {
    expect(matchSlashCommands('/co').map((c) => c.name)).toEqual(['compact'])
    expect(matchSlashCommands('/co', true)).toEqual([])
    expect(matchSlashCommands('hello')).toEqual([])
  })
})

describe('app-server allowlist', () => {
  it('allows client methods and rejects everything else', () => {
    expect(isAllowedAppServerMethod('thread/start')).toBe(true)
    expect(isAllowedAppServerMethod('account/accessToken/read')).toBe(false)
    expect(isAllowedAppServerMethod('initialize')).toBe(false)
    expect(isAllowedAppServerMethod(42)).toBe(false)
  })
})
