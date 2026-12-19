import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DesktopSettingsStore } from './desktopSettingsStore.js'

let dir: string
let file: string
beforeEach(() => { dir = mkdtempSync(path.join(os.tmpdir(), 'codic-settings-')); file = path.join(dir, 'settings.json') })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('DesktopSettingsStore', () => {
  it('keeps preview consent local and defaults to private on upgrade, invalid data or reset', () => {
    const key = 'notifications-previews-enabled'
    writeFileSync(file, JSON.stringify({ version: 1, values: { [key]: 'true' } }))
    const device = new DesktopSettingsStore(file)
    expect(device.get(key)).toBe(false)
    expect(() => device.set(key, 1)).toThrow()
    device.set(key, true)
    device.flush()
    const reopened = new DesktopSettingsStore(file)
    expect(reopened.get(key)).toBe(true)
    expect(new DesktopSettingsStore(path.join(dir, 'other.json')).get(key)).toBe(false)
    reopened.reset([key])
    reopened.flush()
    expect(new DesktopSettingsStore(file).get(key)).toBe(false)
  })

  it('starts from defaults and persists changes across instances', () => {
    const a = new DesktopSettingsStore(file, 0)
    expect(a.get('sansFontSize')).toBe(14)
    a.setMany({ sansFontSize: 16, appearanceTheme: 'dark' })
    a.flush()
    const b = new DesktopSettingsStore(file, 0)
    expect(b.get('sansFontSize')).toBe(16)
    expect(b.get('appearanceTheme')).toBe('dark')
  })

  it('rejects an invalid patch without applying any part of it', () => {
    const s = new DesktopSettingsStore(file, 0)
    expect(() => s.setMany({ sansFontSize: 15, codeFontSize: 500 })).toThrow()
    expect(s.get('sansFontSize')).toBe(14)
    expect(() => s.set('unknown-key', 1)).toThrow()
  })

  it('notifies subscribers only about real changes', () => {
    const s = new DesktopSettingsStore(file, 0)
    const seen: string[][] = []
    s.subscribe((changed) => seen.push(Object.keys(changed)))
    s.set('sansFontSize', 14)
    s.set('sansFontSize', 15)
    expect(seen).toEqual([['sansFontSize']])
  })

  it('resets chosen keys to their defaults', () => {
    const s = new DesktopSettingsStore(file, 0)
    s.setMany({ sansFontSize: 18, codeFontSize: 15 })
    s.reset(['sansFontSize'])
    expect(s.get('sansFontSize')).toBe(14)
    expect(s.get('codeFontSize')).toBe(15)
  })

  it('moves a corrupt file aside and falls back to defaults', () => {
    writeFileSync(file, '{not json', 'utf8')
    const s = new DesktopSettingsStore(file, 0)
    expect(s.get('sansFontSize')).toBe(14)
    expect(existsSync(`${file}.corrupt`)).toBe(true)
  })

  it('drops stored values that no longer validate', () => {
    writeFileSync(file, JSON.stringify({ version: 1, values: { sansFontSize: 400, appearanceTheme: 'light' } }), 'utf8')
    const s = new DesktopSettingsStore(file, 0)
    expect(s.get('sansFontSize')).toBe(14)
    expect(s.get('appearanceTheme')).toBe('light')
    s.flush()
    expect(JSON.parse(readFileSync(file, 'utf8')).values.sansFontSize).toBe(14)
  })
})
