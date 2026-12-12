import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assertValidSetting, defaultSettings, getSettingDef, sanitizeSettings, type DesktopSettingValues } from '../shared/desktopSettings.js'

export type SettingsListener = (changed: DesktopSettingValues, all: DesktopSettingValues) => void

/**
 * Persists desktop settings to one JSON file (atomic rename, debounced).
 * All three Codex storage kinds (configuration, global-state, persisted-atom) share this file for now.
 * Mirroring `configuration` keys into config.toml `[desktop]` waits for the app-server config service (plan B2).
 */
export class DesktopSettingsStore {
  private values: DesktopSettingValues
  private listeners = new Set<SettingsListener>()
  private timer: NodeJS.Timeout | null = null

  constructor(private filePath: string, private debounceMs = 500) {
    this.values = this.load()
  }

  private load(): DesktopSettingValues {
    try {
      if (!existsSync(this.filePath)) return defaultSettings()
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as { version?: number; values?: unknown }
      return sanitizeSettings(parsed?.values)
    } catch {
      // A corrupt file must not block startup. The previous contents are kept as .corrupt for inspection.
      try { renameSync(this.filePath, `${this.filePath}.corrupt`) } catch { /* ignore */ }
      return defaultSettings()
    }
  }

  getAll(): DesktopSettingValues {
    return { ...this.values }
  }

  get<T = unknown>(key: string): T {
    if (!getSettingDef(key)) throw new Error(`Unknown setting: ${key}`)
    return this.values[key] as T
  }

  /** Validate and apply several keys atomically. Throws before changing anything if one value is invalid. */
  setMany(patch: Record<string, unknown>): DesktopSettingValues {
    for (const [key, value] of Object.entries(patch)) assertValidSetting(key, value)
    const changed: DesktopSettingValues = {}
    for (const [key, value] of Object.entries(patch)) {
      if (JSON.stringify(this.values[key]) === JSON.stringify(value)) continue
      this.values[key] = value
      changed[key] = value
    }
    if (Object.keys(changed).length) {
      this.scheduleWrite()
      for (const l of this.listeners) l(changed, this.getAll())
    }
    return changed
  }

  set(key: string, value: unknown): void {
    this.setMany({ [key]: value })
  }

  reset(keys?: string[]): DesktopSettingValues {
    const defaults = defaultSettings()
    const target = keys ?? Object.keys(defaults)
    const patch: Record<string, unknown> = {}
    for (const k of target) if (k in defaults) patch[k] = defaults[k]
    return this.setMany(patch)
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private scheduleWrite(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.debounceMs)
    this.timer.unref?.()
  }

  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    mkdirSync(path.dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify({ version: 1, values: this.values }, null, 2), 'utf8')
    renameSync(tmp, this.filePath)
  }
}
