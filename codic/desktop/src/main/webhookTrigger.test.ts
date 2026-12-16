import { describe, expect, it, vi } from 'vitest'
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
  it('sends the signed payload with a timeout and no redirects', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch')
    const config = { url:'http://localhost:8787/hook',secretEnv:'CODIC_HOOK' }
    const env = { CODIC_HOOK:'test' }
    try {
      fetcher.mockResolvedValueOnce(new Response(null,{status:204}))
      expect(await deliverSignedWebhook(config,payload,env)).toEqual({signed:true,delivered:true,reason:'HTTP 204'})
      expect(fetcher).toHaveBeenCalledWith(config.url,expect.objectContaining({
        method:'POST',redirect:'error',signal:expect.any(AbortSignal),body:JSON.stringify(payload),
        headers:{'Content-Type':'application/json','X-Codic-Signature':'sha256='+signWebhookPayload('test',payload)}
      }))
      fetcher.mockResolvedValueOnce(new Response(null,{status:503}))
      expect((await deliverSignedWebhook(config,payload,env)).delivered).toBe(false)
      fetcher.mockRejectedValueOnce(new Error('Timeout'))
      expect((await deliverSignedWebhook(config,payload,env)).reason).toBe('Receiver unavailable')
    } finally { fetcher.mockRestore() }
  })
  it('refuses non-local URLs and missing configuration', async () => {
    expect((await deliverSignedWebhook({ url: 'https://example.com', secretEnv: 'CODIC_HOOK' }, payload, { CODIC_HOOK: 's' })).reason).toBe('not-a-local-url')
    expect((await deliverSignedWebhook({ url: 'http://localhost/hook', secretEnv: 'CODIC_HOOK' }, payload, {})).reason).toBe('missing-secret')
  })
})
