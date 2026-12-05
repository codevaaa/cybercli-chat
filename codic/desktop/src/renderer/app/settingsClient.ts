import { useSyncExternalStore } from 'react'
import { defaultSettings, type DesktopSettingValues } from '../../shared/desktopSettings'

type Listener = () => void

/** Renderer-side mirror of the persisted desktop settings. Writes are optimistic and rolled back if main rejects them. */
class SettingsClient {
  private values: DesktopSettingValues = defaultSettings()
  private listeners = new Set<Listener>()
  private started = false
  loaded = false
  lastError: string | null = null

  private bridge() {
    return typeof window !== 'undefined' ? window.codic?.settings : undefined
  }

  start(): void {
    if (this.started) return
    this.started = true
    const b = this.bridge()
    if (!b) return
    void b.getAll().then((all) => { this.values = { ...this.values, ...all }; this.loaded = true; this.emit() }).catch(() => undefined)
    b.onChange(({ all }) => { this.values = { ...this.values, ...all }; this.emit() })
  }

  subscribe = (l: Listener): (() => void) => {
    this.start()
    this.listeners.add(l)
    return () => { this.listeners.delete(l) }
  }

  getSnapshot = (): DesktopSettingValues => this.values

  private emit(): void {
    for (const l of this.listeners) l()
  }

  async set(patch: Record<string, unknown>): Promise<boolean> {
    const previous = this.values
    this.values = { ...this.values, ...patch }
    this.lastError = null
    this.emit()
    const b = this.bridge()
    if (!b) return true
    try {
      this.values = { ...this.values, ...(await b.set(patch)) }
      this.emit()
      return true
    } catch (e) {
      this.values = previous
      this.lastError = e instanceof Error ? e.message : 'Setting could not be saved.'
      this.emit()
      return false
    }
  }

  async reset(keys?: string[]): Promise<void> {
    const b = this.bridge()
    if (!b) { this.values = { ...this.values, ...pick(defaultSettings(), keys) }; this.emit(); return }
    this.values = { ...this.values, ...(await b.reset(keys)) }
    this.emit()
  }
}

const pick = (obj: DesktopSettingValues, keys?: string[]): DesktopSettingValues =>
  keys ? Object.fromEntries(keys.filter((k) => k in obj).map((k) => [k, obj[k]])) : obj

export const settingsClient = new SettingsClient()

export function useDesktopSettings(): DesktopSettingValues {
  return useSyncExternalStore(settingsClient.subscribe, settingsClient.getSnapshot, settingsClient.getSnapshot)
}
