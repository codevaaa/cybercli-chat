import { describe, expect, it, vi } from 'vitest'
import { plugins } from '../shared/plugins'
import { lookupPlugin } from './plugins'
import { isAllowedAppServerMethod } from '../shared/appServerAllowlist'

const samples = {
  github: [{ number: 4, title: 'Bug fix', pull_request: {} }, { number: 1, title: 'Add test' }],
  gitlab: [{ iid: 26, title: 'Bug report' }],
  npm: {version:'1.0.0', description:'Package'},
  pypi: {info: {version:'1.0.0', summary:'Package'}},
  crates: {crate: {max_version:'1.0.0', description:'Package'}},
  rubygems: {version:'1.0.0', info:'Package'},
}

describe('public read-only plugins', () => {
  it.each(plugins)('queries $title from a fixed host without credentials', async plugin => {
    const fetcher = vi.fn(async () => Response.json(samples[plugin.id]))
    const result = await lookupPlugin(plugin.id,plugin.example,{[plugin.id]:true},fetcher)
    expect(fetcher).toHaveBeenCalledWith(expect.stringMatching('^https://' + plugin.host + '/'), {
      credentials:'omit', redirect:'error', signal:expect.any(AbortSignal), headers:{Accept:'application/json', 'User-Agent':expect.any(String)},
    })
    expect(result.query).toBe(plugin.example)
    expect(result.entries).toEqual(plugin.id === 'github' ? ['PR #4 · Bug fix', 'Issue #1 · Add test']
      : plugin.id === 'gitlab' ? ['Issue #26 · Bug report'] : [plugin.example + ' · 1.0.0','Package'])
  })
  it('supports scoped packages, trims inputs and strips control characters', async () => {
    const fetcher = vi.fn(async () => Response.json({version:'2.0.0', description:'Hi\n\u202Ethere'}))
    const result = await lookupPlugin('npm',' @types/node ',{npm:true},fetcher)
    expect(fetcher).toHaveBeenCalledWith('https://registry.npmjs.org/@types%2fnode/latest', expect.anything())
    expect(result.entries).toEqual(['@types/node · 2.0.0','Hi there'])
    expect(isAllowedAppServerMethod('codic/plugins/lookup')).toBe(true)
  })
  it('blocks unknown or disabled plugins and rejects path, URL, and query injection', async () => {
    const request = vi.fn()
    for (const [id,query] of [['unknown','a'], ['pypi','a'], ['github','a/../b'], ['github','../repo'], ['gitlab','a/%2e%2e'], ['npm','https://a'], ['npm','x?secret=1'], ['npm','x'.repeat(215)]]) {
      await expect(lookupPlugin(id,query,{npm:true,github:true,gitlab:true,pypi:false},request)).rejects.toThrow()
    }
    expect(request).not.toHaveBeenCalled()
  })
  it('reports rate limits, network errors and invalid or oversized results', async () => {
    for (const [response, pattern] of [
      [new Response(null,{status:404}),/No public/],
      [new Response(null,{status:429}),/request limit/],
      [new Response(null,{status:502}),/HTTP 502/],
      [new Response('bad JSON'),/valid JSON/],
      [new Response('a'.repeat(2097153)),/2 MB/],
      [Response.json({}),/unexpected/],
    ] as const) {
      await expect(lookupPlugin('npm','react',{npm:true},async () => response)).rejects.toThrow(pattern)
    }
    await expect(lookupPlugin('npm','react',{npm:true},async () => { throw new TypeError('network') })).rejects.toThrow(/Could not reach/)
  })
})
