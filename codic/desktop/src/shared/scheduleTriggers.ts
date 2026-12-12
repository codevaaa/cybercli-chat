// Pure helpers for scheduled-task triggers: interval timing and the local signed-webhook trigger.
// No node/electron imports, so this is safe in both the main and renderer bundles. The HMAC signature
// itself is produced at delivery time in main (src/main/webhookTrigger.ts), which is the seamed part.

export const RECURRENCE_OPTIONS = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'interval', label: 'Every N minutes' },
] as const
export type Recurrence = (typeof RECURRENCE_OPTIONS)[number]['value']

export const MIN_INTERVAL_MINUTES = 1
export const MAX_INTERVAL_MINUTES = 10_080 // one week

export const isValidIntervalMinutes = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= MIN_INTERVAL_MINUTES && n <= MAX_INTERVAL_MINUTES

/** First interval boundary strictly after `fromMs`, measured in whole steps from `anchorMs`. */
export function nextIntervalRun(anchorMs: number, everyMinutes: number, fromMs: number): number {
  if (!isValidIntervalMinutes(everyMinutes)) return anchorMs
  const step = everyMinutes * 60_000
  if (anchorMs > fromMs) return anchorMs
  const steps = Math.floor((fromMs - anchorMs) / step) + 1
  return anchorMs + steps * step
}

/** Only local endpoints are allowed for the webhook trigger. */
export function isLocalWebhookUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    if (u.username || u.password) return false
    const host = u.hostname.toLowerCase()
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
  } catch { return false }
}

/** The env-var NAME that holds the webhook signing secret — never the secret value itself. */
export const isSecretEnvName = (name: string): boolean => /^[A-Z_][A-Z0-9_]{0,63}$/.test(name)

export interface WebhookPayload { taskId: string; scheduleId: string; title: string; firedAt: string }

/** Deterministic canonical string that the signer and any receiver both hash. */
export function webhookCanonicalPayload(p: WebhookPayload): string {
  return [p.firedAt, p.scheduleId, p.taskId, p.title].join('\n')
}

/** Human label for a schedule's cadence, used in the task lists. */
export function describeRecurrence(recurrence: Recurrence, intervalMinutes: number | null): string {
  if (recurrence === 'interval') return intervalMinutes ? `every ${intervalMinutes} min` : 'interval'
  return recurrence
}
