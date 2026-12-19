import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API_BASE } from '@lib/api'
import DownloadCodicPage from './DownloadCodicPage'

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function render() {
  await act(async () => root.render(<MemoryRouter><DownloadCodicPage /></MemoryRouter>))
}

it('shows live availability cards and enables only artifacts published by the catalog', async () => {
  const fetcher = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ windows: { available: true, url: '/api/v1/downloads/codic/windows', version: '0.1.7', arch: 'x64', signed: false, size: 10_485_760 } }),
  })
  vi.stubGlobal('fetch', fetcher)
  await render()

  expect(fetcher).toHaveBeenCalledWith(`${API_BASE}/downloads/codic`, expect.objectContaining({ credentials: 'omit', cache: 'no-store' }))
  expect(host.querySelectorAll('#codic-downloads article')).toHaveLength(3)
  expect(host.textContent).toContain('1 platform currently has a published installer.')
  expect(host.textContent).toContain('Windows')
  expect(host.textContent).toContain('macOS')
  expect(host.textContent).toContain('Linux')
  const links = [...host.querySelectorAll('a[href*="/downloads/codic/"]')]
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('href')).toBe(`${API_BASE}/downloads/codic/windows`)
  expect(host.textContent).toContain('Version 0.1.7')
  expect(host.textContent).toContain('Unsigned preview installer')
  expect(host.textContent).toContain('Coming soon')
})

it('keeps every platform unavailable when the catalog has no published artifacts', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ windows: { available: false } }) }))
  await render()

  expect(host.textContent).toContain('No Codic installers are currently published.')
  expect(host.querySelectorAll('a[href*="/downloads/codic/"]')).toHaveLength(0)
  expect([...host.querySelectorAll('button[disabled]')]).toHaveLength(3)
  expect(host.textContent).toContain('A Windows installer will appear here after it is published.')
  expect(host.textContent).toContain('A macOS installer will appear here after it is published.')
  expect(host.textContent).toContain('A Linux installer will appear here after it is published.')
})

it('shows the full installer checksum and copies it for verification', async () => {
  const sha256 = 'a'.repeat(64)
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ windows: { available: true, url: '/api/v1/downloads/codic/windows', version: '0.1.12', sha256 } }),
  }))
  await render()

  expect(host.textContent).toContain(sha256)
  const copyButton = host.querySelector<HTMLButtonElement>('button[aria-label="Copy SHA-256 checksum for Windows"]')
  expect(copyButton).not.toBeNull()
  await act(async () => copyButton?.click())
  expect(writeText).toHaveBeenCalledWith(sha256)
  expect(copyButton?.textContent).toContain('Copied')
})

it('fails closed and offers no download link when availability cannot be checked', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
  await render()

  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Downloads are disabled until the catalog responds.')
  expect(host.textContent).toContain('Release availability could not be checked.')
  expect(host.querySelectorAll('a[href*="/downloads/codic/"]')).toHaveLength(0)
  expect([...host.querySelectorAll('button[disabled]')]).toHaveLength(3)
})

it('rejects a catalog download URL that points outside the expected Codic endpoint', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ windows: { available: true, url: 'https://example.com/installer.exe', version: '9.9.9' } }),
  }))
  await render()

  expect(host.querySelectorAll('a[href*="/downloads/codic/"]')).toHaveLength(0)
  expect(host.textContent).toContain('Download link unavailable')
  expect(host.textContent).toContain('A catalog entry needs a valid Codic download link before it can be offered.')
  expect(host.textContent).not.toContain('Version 9.9.9')
})

it('omits structured or oversized artifact metadata without breaking a valid download', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      windows: {
        available: true,
        url: '/api/v1/downloads/codic/windows',
        version: { current: '0.1.8' },
        arch: ['x64', 'arm64'],
        size: 10_485_760,
      },
      macos: {
        available: true,
        url: '/api/v1/downloads/codic/macos',
        version: '0.1.12',
        arch: 'universal',
        signed: true,
        notarized: true,
      },
    }),
  }))
  await render()

  expect(host.querySelectorAll('a[href*="/downloads/codic/"]')).toHaveLength(2)
  expect(host.textContent).not.toContain('[object Object]')
  expect(host.textContent).not.toContain('x64,arm64')
  expect(host.textContent).toContain('universal')
  expect(host.textContent).toContain('Signed installer')
  expect(host.textContent).toContain('Notarized')
  expect(host.textContent).toContain('10.0 MB')
})

it('links to the Codic account and keeps a static hero when WebGL is unavailable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))
  await render()
  expect(host.querySelector('a[href="/codic/account"]')).not.toBeNull()
  expect(host.querySelector('.codic-stage img')?.getAttribute('src')).toBe('/codic/terminal.webp')
  expect(host.querySelector('.codic-motion')).toBeNull()
  expect(host.querySelector('a[href="#codic-tour"]')).not.toBeNull()
})

it('walks through edit review, helper limits, browser pins and the desktop gallery locally', async () => {
  const requests = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) })
  vi.stubGlobal('fetch', requests)
  await render()
  const click = async (text: string) => {
    const button = [...host.querySelectorAll<HTMLButtonElement>('#codic-tour button')].find(b => b.textContent?.trim() === text)
    expect(button).toBeDefined()
    await act(async () => button!.click())
  }
  await click('Approve')
  expect(host.textContent).toContain('Edit approved')
  await click('Reset')
  await click('Decline')
  expect(host.textContent).toContain('Edit declined')
  await click('Parallel agents')
  const slider = host.querySelector<HTMLInputElement>('input[type="range"]')!
  const changeLimit = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, value)
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  expect(slider.value).toBe('3')
  await changeLimit('8')
  expect(host.querySelectorAll('.codic-roles [data-active="true"]')).toHaveLength(8)
  expect(host.textContent).toContain('8 read-only reports')
  await changeLimit('0')
  expect(host.textContent).toContain('Enable helpers to run /swarm.')
  await click('Browser')
  await act(async () => host.querySelector<HTMLButtonElement>('.codic-sample')!.click())
  expect(host.textContent).toContain('50% from the left')
  await click('Clear pin')
  expect(host.querySelector('.codic-sample b')).toBeNull()
  await click('Mini & Pets')
  expect(host.querySelector('a[href="/codic/pets-gallery.png"]')).not.toBeNull()
  await click('Providers')
  await click('Next step')
  expect(host.textContent).toContain('unique instance ID')
  await click('Next step')
  expect(host.textContent).toContain('Leave Models blank')
  await click('Skills')
  await click('accessibility')
  expect(host.textContent).toContain('/skill:accessibility')
  expect(requests).toHaveBeenCalledTimes(1)
})

it('rejects a catalog link with embedded user information on the expected host', async () => {
  const url = new URL(`${API_BASE}/downloads/codic/windows`)
  url.username = 'user'
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ windows: { available: true, url: url.href } }) }))
  await render()
  expect(host.querySelector('a[download]')).toBeNull()
  expect(host.textContent).toContain('Download link unavailable')
})

it('keeps downloads disabled on a verification page and retries the JSON catalog', async () => {
  const fetcher=vi.fn()
    .mockResolvedValueOnce(new Response('<html>Checking browser</html>',{status:403,headers:{'Content-Type':'text/html; charset=UTF-8'}}))
    .mockResolvedValueOnce(Response.json({windows:{available:false}}))
  vi.stubGlobal('fetch',fetcher)
  await render()
  expect(host.textContent).toContain('web page instead of the release list')
  expect(host.querySelector('a[download]')).toBeNull()
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Refresh Codic release availability"]')!.click())
  expect(host.textContent).toContain('No Codic installers are currently published.')
  expect(host.textContent).not.toContain('web page instead of the release list')
})

it('keeps Intel and Apple silicon downloads distinct', async () => {
  const item = (arch: string) => ({ available:true, signed:true, notarized:true, arch, url:'/api/v1/downloads/codic/macos-' + arch })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({'macos-arm64':item('arm64'),'macos-x64':item('x64')})))
  await render()
  expect(host.textContent).toContain('Apple silicon')
  expect(host.textContent).toContain('Intel')
  expect(host.querySelectorAll('#codic-downloads a[href*="/codic/macos-"]')).toHaveLength(2)
})
