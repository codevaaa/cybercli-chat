// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PluginsPage } from './PluginsPage'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  Reflect.deleteProperty(window,'codic')
  Reflect.deleteProperty(navigator,'clipboard')
})

it('loads only local configuration until a user explicitly runs a lookup, then copies the selected results', async () => {
  const writeText = vi.fn()
  Object.defineProperty(navigator,'clipboard',{value:{writeText}, configurable:true})
  let enabled = false
  const request = vi.fn(async (method:string, p:Record<string,unknown>) => {
    if (method === 'config/read') return {publicPlugins:true, config:{public_plugins:{npm:enabled}}}
    if (method === 'config/value/write') { enabled = Boolean(p.value); return }
    if (method === 'codic/plugins/lookup') return { query:'react', entries:['react · 19'] }
    throw new Error(method)
  })
  Object.assign(window,{codic:{appServer:{request}}})
  await act(async () => root.render(<PluginsPage/>))
  expect(host.querySelectorAll('article')).toHaveLength(6)
  const card = host.querySelector('article[aria-label="npm"]')!
  const click = async (name: string) => act(async () => [...host.querySelectorAll('button')].find(button => button.textContent === name)!.click())
  await act(async () => card.querySelector('button')!.click())
  expect(request).toHaveBeenCalledWith('config/value/write',expect.objectContaining({keyPath:'public_plugins.npm',value:true}))
  await click('Enabled (1)')
  expect(host.querySelectorAll('article')).toHaveLength(1)
  const input = card.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'react')
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  expect(request).not.toHaveBeenCalledWith('codic/plugins/lookup',expect.anything())
  await click('Look up')
  expect(request).toHaveBeenCalledWith('codic/plugins/lookup',{ id:'npm',query:'react' })
  expect(writeText).not.toHaveBeenCalled()
  await click('Copy for chat')
  expect(writeText).toHaveBeenCalledWith('Public data from registry.npmjs.org for react\nreact · 19')
  await click('Disable')
  expect(enabled).toBe(false)
  expect(host.querySelectorAll('article')).toHaveLength(0)
})

it('does not claim support when the external engine has no plugin capability', async () => {
  Object.assign(window,{codic:{appServer:{request:async () => ({config:{}})}}})
  await act(async () => root.render(<PluginsPage/>))
  expect(host.textContent).toContain('Switch to the built-in runtime')
  expect(host.querySelector('article')).toBeNull()
})
