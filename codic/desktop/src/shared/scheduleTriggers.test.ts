import { describe, expect, it } from 'vitest'
import { describeRecurrence, isLocalWebhookUrl, isSecretEnvName, isValidIntervalMinutes, MAX_INTERVAL_MINUTES, nextIntervalRun, RECURRENCE_OPTIONS, webhookCanonicalPayload } from './scheduleTriggers'

describe('scheduleTriggers', () => {
  it('offers an interval recurrence option', () => {
    expect(RECURRENCE_OPTIONS.map((o) => o.value)).toEqual(['once', 'daily', 'weekly', 'interval'])
  })
  it('validates the interval bounds', () => {
    expect(isValidIntervalMinutes(1)).toBe(true)
    expect(isValidIntervalMinutes(MAX_INTERVAL_MINUTES)).toBe(true)
    expect(isValidIntervalMinutes(0)).toBe(false)
    expect(isValidIntervalMinutes(MAX_INTERVAL_MINUTES + 1)).toBe(false)
    expect(isValidIntervalMinutes(1.5)).toBe(false)
    expect(isValidIntervalMinutes('5')).toBe(false)
  })
  it('advances to the next interval boundary strictly after now', () => {
    const anchor = Date.UTC(2026, 0, 1, 0, 0, 0)
    expect(nextIntervalRun(anchor, 30, anchor - 1000)).toBe(anchor) // future anchor keeps its time
    expect(nextIntervalRun(anchor, 30, anchor)).toBe(anchor + 30 * 60_000)
    expect(nextIntervalRun(anchor, 30, anchor + 31 * 60_000)).toBe(anchor + 60 * 60_000)
  })
  it('accepts only local webhook URLs', () => {
    expect(isLocalWebhookUrl('http://localhost:8787/hook')).toBe(true)
    expect(isLocalWebhookUrl('https://127.0.0.1/hook')).toBe(true)
    expect(isLocalWebhookUrl('http://example.com/hook')).toBe(false)
    expect(isLocalWebhookUrl('ftp://localhost')).toBe(false)
    expect(isLocalWebhookUrl('not a url')).toBe(false)
  })
  it('requires an env-var NAME, never a literal secret', () => {
    expect(isSecretEnvName('CODIC_WEBHOOK_SECRET')).toBe(true)
    expect(isSecretEnvName('lower')).toBe(false)
    expect(isSecretEnvName('has space')).toBe(false)
  })
  it('builds a deterministic canonical payload', () => {
    const p = { taskId: 't1', scheduleId: 's1', title: 'Nightly', firedAt: '2026-01-01T00:00:00.000Z' }
    expect(webhookCanonicalPayload(p)).toBe('2026-01-01T00:00:00.000Z\ns1\nt1\nNightly')
  })
  it('describes a schedule cadence for the task list', () => {
    expect(describeRecurrence('daily', null)).toBe('daily')
    expect(describeRecurrence('interval', 30)).toBe('every 30 min')
    expect(describeRecurrence('interval', null)).toBe('interval')
  })
})
