import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API_BASE } from '@lib/api'
import DownloadCodicPage from './DownloadCodicPage'

let root: Root
let host: HTMLDivElement
const signedWindows = { available: true, signed: true, url: '/api/v1/downloads/codic/windows' }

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
    json: async () => ({ windows: { ...signedWindows, version: '0.1.7', arch: 'x64', size: 10_485_760 } }),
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
  expect(host.textContent).toContain('Signed installer')
  expect(host.textContent).not.toContain('Automatic updates')
  expect(host.textContent).toContain('Coming soon')
})

it('withholds links and checksums unless signing and Mac notarization are explicitly confirmed', async () => {
  const sha256 = 'b'.repeat(64)
  const artifact = (id: string) => ({ available: true, sha256, url: '/api/v1/downloads/codic/' + id })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    windows: { ...artifact('windows'), signed: false },
    linux: artifact('linux'),
    macos: { ...artifact('macos'), signed: true, notarized: false },
    'macos-arm64': { ...artifact('macos-arm64'), signed: true },
    'macos-x64': { ...artifact('macos-x64'), signed: 'true', notarized: true },
  })))
  await render()

  expect(host.querySelector('a[download]')).toBeNull()
  expect(host.textContent).not.toContain(sha256)
  expect(host.querySelectorAll('#codic-downloads article button[disabled]')).toHaveLength(5)
  expect(host.textContent).toContain('No Codic installers are available for download right now.')
  expect(host.textContent).toContain('signing and notarization')
})

it('allows manual installation during a staged rollout and withdraws it when paused on refresh', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ windows: { ...signedWindows, rollout: { state: 'staged', percentage: 25 } } }))
    .mockResolvedValueOnce(Response.json({ windows: { available: false, rollout: { state: 'paused', percentage: 0 } } }))
  vi.stubGlobal('fetch', fetcher)
  await render()

  const link = host.querySelector('a[download]')
  expect(link?.getAttribute('href')).toBe(`${API_BASE}/downloads/codic/windows`)
  const description = document.getElementById(link!.getAttribute('aria-describedby')!)
  expect(description?.textContent).toContain('25% of Windows installations')
  expect(description?.textContent).toContain('manually')

  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="Refresh Codic release availability"]')!.click())
  expect(host.querySelector('a[download]')).toBeNull()
  expect(host.textContent).toContain('Windows downloads and automatic updates are paused.')
  expect(host.textContent).not.toContain('25%')
})

it('reports a general Windows rollout and offers the signed installer', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    windows: { ...signedWindows, rollout: { state: 'general', percentage: 100 } },
  })))
  await render()
  expect(host.textContent).toContain('Automatic updates are available to all Windows installations.')
  expect(host.querySelector('a[download]')?.getAttribute('href')).toBe(`${API_BASE}/downloads/codic/windows`)
})

it.each([
  { state: 'paused', percentage: 0 },
  { state: 'staged', percentage: '25' },
  { state: 'staged', percentage: 0 },
  { state: 'staged', percentage: 100 },
  { state: 'general', percentage: 50 },
  { state: 'unknown', percentage: 12 },
])('blocks a listed Windows installer for $state at $percentage without blocking Linux', async rollout => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
    windows: { ...signedWindows, rollout },
    linux: { available: true, signed: true, url: '/api/v1/downloads/codic/linux' },
  })))
  await render()
  expect(host.querySelectorAll('a[download]')).toHaveLength(1)
  expect(host.querySelector('a[download]')?.getAttribute('href')).toBe(`${API_BASE}/downloads/codic/linux`)
  expect(host.textContent).toContain('1 platform currently has a published installer.')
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
    json: async () => ({ windows: { ...signedWindows, version: '0.1.12', sha256 } }),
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

it.each(['https://example.com/installer.exe', 'https://[invalid', null])('rejects an invalid catalog download URL %s', async url => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ windows: { ...signedWindows, url, version: '9.9.9' } }),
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
        ...signedWindows,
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
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ windows: { ...signedWindows, url: url.href } }) }))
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

it('separates five manual preview assets from the signed feed and honors a pause',async()=>{
  const fetcher = vi.fn().mockResolvedValue({ok:true,json:async()=>({windows:{available:false}})})
  vi.stubGlobal('fetch',fetcher)
  await render()
  const box = host.querySelector('#codic-preview')!
  expect(box.textContent).toContain('unsigned')
  expect(box.textContent).toContain('Naarad')
  expect(box.textContent).toContain('Connect browser')
  const choose = async (os:string) => {
    await act(async()=>[...box.querySelectorAll('button')].find(button=>button.textContent===os)!.click())
    return [...box.querySelectorAll<HTMLAnchorElement>('.cp-installer')].map(link=>link.href)
  }
  const {default:preview}=await import('./codic/preview.json')
  const v=preview.version
  expect(box.querySelectorAll('.cp-connect li')).toHaveLength(3)
  expect(box.textContent).toContain('Use email or Google')
  expect(box.textContent).toContain('Codic is connected')
  expect(v).toMatch(/^\d+\.\d+\.\d+$/)
  expect(host.querySelector('a[href*="github.com"]')).toBeNull()
  expect(box.textContent).not.toContain('Release notes')
  const base=API_BASE.replace(/\/+$/, '')+'/downloads/preview/codic/'+v+'/'
  expect(await choose('Windows')).toEqual([base+'Codic-Setup-'+v+'.exe'])
  expect(box.querySelector('.cp-options details code')?.textContent).toMatch(/^[a-f0-9]{64}$/)
  expect(await choose('macOS')).toEqual([base+'Codic-'+v+'-arm64.dmg',base+'Codic-'+v+'-x64.dmg'])
  expect(box.querySelectorAll('.cp-options details code')).toHaveLength(2)
  expect(await choose('Linux')).toEqual([base+'Codic-'+v+'.AppImage',base+'codic-desktop_'+v+'_amd64.deb'])
  fetcher.mockResolvedValue({ok:true,json:async()=>({windows:{available:false,rollout:{state:'paused',percentage:0}}})})
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Refresh Codic release availability"]')!.click())
  expect(await choose('Windows')).toEqual([])
  expect(box.querySelector('.cp-options details')).toBeNull()
  expect(box.textContent).toContain('Windows downloads are paused.')
})
