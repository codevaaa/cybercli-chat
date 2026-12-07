import { describe, expect, it } from 'vitest'
import { deliverSignedWebhook, signWebhookPayload } from './webhookTrigger.js'

const payload = { taskId: 't1', scheduleId: 's1', title: 'Nightly', firedAt: '2026-01-01T00:00:00.000Z' }

describe('webhookTrigger', () => {
  it('signs the payload deterministically with HMAC-SHA256', () => {
    const a = signWebhookPayload('secret', payload)
    const b = signWebhookPayload('secret', payload)
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(signWebhookPayload('other', payload)).not.toBe(a)
  })
  it('signs but does not deliver over the network (seamed)', () => {
    expect(deliverSignedWebhook({ url: 'http://localhost:8787/hook', secretEnv: 'CODIC_HOOK' }, payload, { CODIC_HOOK: 's' }))
      .toEqual({ signed: true, delivered: false, reason: 'seamed' })
  })
  it('refuses non-local URLs and missing secrets', () => {
    expect(deliverSignedWebhook({ url: 'https://example.com', secretEnv: 'CODIC_HOOK' }, payload, { CODIC_HOOK: 's' }).reason).toBe('not-a-local-url')
    expect(deliverSignedWebhook({ url: 'http://localhost/hook', secretEnv: 'CODIC_HOOK' }, payload, {}).reason).toBe('missing-secret')
  })
})
