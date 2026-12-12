import { useCallback, useEffect, useState } from 'react'
import type { AppServerConnectionState } from '../../shared/contracts'

export async function callAppServer<T = unknown>(method: string, params?: unknown): Promise<T> {
  const bridge = window.codic?.appServer
  if (!bridge) throw new Error('The desktop bridge is unavailable.')
  const result = await bridge.request<T>(method, params)
  if (['config/value/write', 'config/batchWrite', 'skills/config/write', 'skills/import'].includes(method)) window.dispatchEvent(new Event('codic-config-changed'))
  return result
}

export function useAppServerState(): AppServerConnectionState {
  const [state, setState] = useState<AppServerConnectionState>('disconnected')
  useEffect(() => {
    const b = window.codic?.appServer
    if (!b) { setState('unavailable'); return }
    let active = true
    void b.status().then((s) => { if (active) setState(s.state) }).catch(() => { if (active) setState('failed') })
    const off = b.onConnectionChange((s) => setState(s))
    return () => { active = false; off() }
  }, [])
  return state
}

export interface AsyncState<T> { data: T | null; error: string | null; loading: boolean; reload(): void }

/** Loads app-server data on mount and when `deps` change. A JSON-RPC "not supported" error is shown as is, never hidden. */
export function useAppServerQuery<T>(method: string, params: unknown, deps: unknown[] = []): AsyncState<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    callAppServer<T>(method, params)
      .then((r) => { if (active) { setData(r); setError(null) } })
      .catch((e) => { if (active) { setData(null); setError(e instanceof Error ? e.message : String(e)) } })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, tick, ...deps])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { data, error, loading, reload }
}

/** `config/value/write` helper. */
export const writeConfigValue = (keyPath: string, value: unknown) =>
  callAppServer('config/value/write', { keyPath, value, mergeStrategy: 'replace' })

export const writeConfigBatch = (edits: Array<{ keyPath: string; value: unknown }>) =>
  callAppServer('config/batchWrite', { edits: edits.map((e) => ({ ...e, mergeStrategy: 'replace' as const })) })

/** Read a dotted path from the effective config object. */
export function getPath(obj: unknown, keyPath: string): unknown {
  let cur: any = obj
  for (const part of keyPath.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = cur[part]
  }
  return cur
}
