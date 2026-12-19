import { describe, expect, it } from 'vitest'
import { summarizeProviderStatus } from './providerStatus.js'

describe('summarizeProviderStatus', () => {
  it('reports degraded clusters with a plain reason', () => {
    const s = summarizeProviderStatus({ overall: 'unknown', clusters: [{ name: 'Madhav', status: 'degraded', reason: 'auth_issue' }, { name: 'Ravan', status: 'unknown', reason: 'timeout' }] })
    expect(s.level).toBe('degraded')
    expect(s.affected).toEqual([{ name: 'Madhav', reason: 'the gateway cannot sign in to it' }])
    expect(s.message).toContain('Madhav')
  })

  it('reports an outage when infrastructure is down', () => {
    expect(summarizeProviderStatus({ overall: 'major_outage', clusters: [] }).level).toBe('down')
    expect(summarizeProviderStatus({ overall: 'partial_outage', clusters: [] }).level).toBe('down')
  })

  it('warns before a turn when Auto has no route, even if the API is up', () => {
    const status = summarizeProviderStatus({ overall: 'operational', routing: { automatic: 'unconfigured' } })
    expect(status.level).toBe('degraded')
    expect(status.message).toContain('Settings')
  })

  it('distinguishes a paused automatic route from missing settings', () => {
    const status = summarizeProviderStatus({ overall: 'operational', routing: { automatic: 'unavailable' } })
    expect(status.level).toBe('degraded')
    expect(status.message).toContain('paused')
  })

  it('never claims ok for missing or malformed data', () => {
    expect(summarizeProviderStatus(null).level).toBe('unknown')
    expect(summarizeProviderStatus({ overall: 'unknown' }).level).toBe('unknown')
    expect(summarizeProviderStatus({ overall: 'operational', clusters: [] }).level).toBe('ok')
    expect(summarizeProviderStatus({ overall: 'unknown', clusters: [{ name: 'A', status: 'unknown' }] }).level).toBe('unknown')
  })
})
