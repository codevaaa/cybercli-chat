export type ProviderLevel = 'ok' | 'degraded' | 'down' | 'unknown'

export interface ProviderStatusSummary {
  autoOnly?: boolean
  level: ProviderLevel
  affected: Array<{ name: string; reason: string }>
  message: string
}

const REASONS: Record<string, string> = {
  auth_issue: 'the gateway cannot sign in to it',
  rate_limited: 'it is rate limited',
  timeout: 'it is not answering',
  network_error: 'it cannot be reached',
  ping_failed: 'it cannot be reached',
}

/** Reduces the public /status payload to what the UI shows. Anything unexpected is "unknown", never "ok". */
export function summarizeProviderStatus(payload: unknown): ProviderStatusSummary {
  if (!payload || typeof payload !== 'object') return { level: 'unknown', affected: [], message: 'Model service status is unavailable.' }
  const p = payload as { overall?: unknown; clusters?: unknown; routing?: { automatic?: unknown } }
  const clusters = Array.isArray(p.clusters) ? (p.clusters as Array<Record<string, unknown>>) : []
  const affected = clusters
    .filter((c) => c && (c.status === 'degraded' || c.status === 'down'))
    .map((c) => ({ name: String(c.name ?? 'A provider').slice(0, 60), reason: REASONS[String(c.reason)] ?? 'it reported a problem' }))
  if (p.overall === 'major_outage' || p.overall === 'partial_outage') {
    return { level: 'down', affected, message: 'Codeva services are having an outage. New tasks may fail until it is resolved. See the status page.' }
  }
  if (p.routing?.automatic === 'unavailable') {
    return { level: 'degraded', autoOnly: true, affected, message: 'Auto is paused after repeated provider failures. Choose another model or try again later.' }
  }
  if (p.routing?.automatic === 'unconfigured') {
    return { level: 'degraded', autoOnly: true, affected, message: 'Auto has no configured model. Choose a connected provider in Settings or ask the server admin to enable an automatic route.' }
  }
  if (affected.length || p.overall === 'degraded') {
    const names = affected.map((a) => a.name)
    const list = names.length ? ` (${names.join(', ')})` : ''
    return { level: 'degraded', affected, message: `Some model providers are degraded${list}. Replies may be slow or fail. Pick another model if one fails.` }
  }
  if (p.overall !== 'operational') return { level: 'unknown', affected: [], message: 'Model service status is unavailable.' }
  return { level: 'ok', affected: [], message: 'Model providers are reachable.' }
}
