import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { API_BASE } from '@lib/api'
import PlatformDownload from './PlatformDownload'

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

it('checks each Linux package separately and retries unavailable releases', async () => {
  const check=vi.fn().mockResolvedValueOnce({status:404}).mockResolvedValueOnce({type:'opaqueredirect'}).mockRejectedValueOnce(new Error('offline'))
  vi.stubGlobal('fetch',check)
  await act(async()=>root.render(<MemoryRouter><PlatformDownload platform="linux"/></MemoryRouter>))
  expect(check).toHaveBeenCalledWith(API_BASE+'/downloads/Codeva-linux-x64.AppImage',expect.objectContaining({method:'HEAD',redirect:'manual'}))
  expect(host.querySelectorAll('.cv-file')).toHaveLength(1)
  expect(host.querySelector('.cv-file')?.getAttribute('href')).toBe(API_BASE+'/downloads/Codeva-linux-x64.deb')
  expect(host.textContent).toContain('Installer not published')
  await act(async()=>host.querySelector('button')!.click())
  expect(host.textContent).toContain('Could not verify')
})
