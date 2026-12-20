import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SystemStatusPage from './SystemStatusPage'

const { query } = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@tanstack/react-query', () => ({ useQuery: query }))
vi.mock('@components/seo/SEOHead', () => ({ default: () => null }))
vi.mock('../../lib/api', () => ({ default: {} }))

const timestamp = '2026-01-02T12:00:00.000Z'
let host: HTMLDivElement, root: Root
const refetch = vi.fn()
const data = {
  timestamp,
  routing: { automaticCount: 1 },
  totals: { rpm: 2, latencyMs: 1250, completed: 3, failed: 1 },
  models: [
    { model: 'one', provider: 'Test host', automatic: true, id: 'first', activity: [0,0,1,1,1], rpm: 1, completed: 3, failed: 0, latencyMs: 1250 },
    { model: 'two', provider: 'Other host', id: 'second', activity: [0,0,0,0,1], rpm: 1, completed: 0, failed: 1, latencyMs: null },
  ],
}
async function render(metrics: object, health = { data: { timestamp, clusters: [{ name: 'Unused host' }], infrastructure: { api: { status: 'operational' } } } }) {
  query.mockImplementation(({ queryKey }) => ({ refetch, ...(queryKey[1] === '/status/models' ? metrics : health) }))
  await act(async () => root.render(<MemoryRouter><SystemStatusPage /></MemoryRouter>))
}
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.clearAllMocks()
})
async function click(text: string) {
  const button = [...host.querySelectorAll('button')].find(el => el.textContent === text)
  expect(button).toBeDefined()
  await act(async () => button!.click())
}

it('shows measured generation latency, errors, and filterable models without catalog probes', async () => {
  await render({ data })
  expect(host.textContent).toContain('75.0%')
  expect(host.textContent).toContain('1.25 s')
  expect(host.textContent).not.toContain('Unused host')
  expect(host.textContent).toContain('operational')
  await click('7 days')
  expect(query.mock.calls.some(([options]) => options.queryKey[1] === '/status/models/history?range=7d')).toBe(true)
  await click('With errors')
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
  expect(host.querySelector('tbody')!.textContent).toContain('Other host')
  expect(host.querySelector('tbody')!.textContent).toContain('—')
  await click('Auto')
  expect(host.querySelector('tbody')!.textContent).toContain('Test host')
  await click('Pause updates')
  expect(query.mock.calls.at(-1)![0].refetchInterval).toBe(false)
  await click('Refresh')
  expect(refetch).toHaveBeenCalledTimes(3)
})

it('marks stale data and distinguishes empty activity from a failed request', async () => {
  await render({ isError: true, data })
  expect(host.querySelector('[role=alert]')?.textContent).toContain('last successful sample')
  await render({ isError: true })
  expect(host.querySelectorAll('tbody tr')).toHaveLength(0)
  expect(host.textContent).toContain('Data unavailable')
  await render({ data: { ...data, models: [], totals: { rpm: 0, latencyMs: null, completed: 0, failed: 0 } } })
  expect(host.textContent).toContain('No public chat models')
  expect(host.textContent).toContain('Custom API Endpoint')
  expect(host.querySelector('input[type=search]')).toBeNull()
  expect(host.textContent).toContain('No recent samples')
  expect(host.textContent).not.toContain('100%')
})
