import { describe, expect, it, vi } from 'vitest'
import { stillEligible, updateRecovery, acceptsDownload, matchesUpdateManifest, mayRestartWhenIdle, isNewStableVersion, startUpdateSchedule, updateFailureMessage } from './updateFeed.js'
import { fetchCodicUpdateFeedReadiness, hasTrustedUpdatePublisher, inspectCodicUpdateCatalog } from './updateFeed.js'

const sha512 = Buffer.alloc(64, 7).toString('base64')

describe('Codic update feed readiness', () => {
  it('describes the failed update step and whether a retry is scheduled', () => {
    expect(updateFailureMessage('downloading', 30000)).toBe('The update download failed. Codic will check again in 30 seconds.')
    expect(updateFailureMessage('downloaded', null)).toMatch(/installation failed.*Settings/)
    expect(updateFailureMessage('checking', null)).toMatch(/check failed.*Settings/)
  })
  it('installs only matching stable updates while the app is idle',()=>{
    const catalog={ready:true,version:'0.3.0',sha512}
    const info={version:'0.3.0',files:[{url:'Codic-Setup-0.3.0.exe',sha512}]}
    expect(matchesUpdateManifest(catalog,info)).toBe(true)
    expect(matchesUpdateManifest({...catalog,sha512:'other'},info)).toBe(false)
    expect(matchesUpdateManifest(catalog,{...info,version:'1.0.0'})).toBe(false)
    expect(isNewStableVersion('0.3.0','0.2.1')).toBe(true)
    expect(isNewStableVersion('0.3.0-beta','0.2.1')).toBe(false)
    expect(isNewStableVersion('0.2.1','0.2.1')).toBe(false)
    const idle={enabled:true,idleSeconds:901,activeRuns:0,terminals:0,windowsVisible:false}
    expect(mayRestartWhenIdle(idle)).toBe(true)
    for(const change of [{terminals:1},{enabled:false},{windowsVisible:true},{idleSeconds:60},{activeRuns:1}]) expect(mayRestartWhenIdle({...idle,...change})).toBe(false)
  })
  it('requires a matching rollout and rechecks the release before restart', () => {
    const windows = { available:true, signed:true, version:'0.4.0', sha512 }
    const release = (rollout?: unknown) => inspectCodicUpdateCatalog({windows:{...windows,rollout}})
    const cohort = (percentage:number) => release({state:'staged',percentage})
    const feed = { version: windows.version, files:[{url:'Codic Setup 0.4.0.exe', sha512}] }
    expect(matchesUpdateManifest(cohort(10),feed)).toBe(false)
    expect(matchesUpdateManifest(cohort(10),{...feed,stagingPercentage:10})).toBe(true)
    expect(matchesUpdateManifest(release(),{...feed,stagingPercentage:10})).toBe(false)
    expect(stillEligible(cohort(10),cohort(25))).toBe(true)
    expect(stillEligible(cohort(25),cohort(10))).toBe(false)
    expect(stillEligible(cohort(25),release({state:'general',percentage:100}))).toBe(true)
    expect(stillEligible(release(),cohort(25))).toBe(false)
    expect(stillEligible(release(),{...release(),sha512:'other'})).toBe(false)
    expect(stillEligible(release(),{...release(),version:'0.5.0'})).toBe(false)
    for (const rollout of [null,{}, {state:'paused',percentage:0}, {state:'staged',percentage:5.5}, {state:'general',percentage:50}]) {
      expect(release(rollout)).toEqual({ready:false,version:null,sha512:null,rolloutPercentage:0})
      expect(stillEligible(release(),release(rollout))).toBe(false)
    }
  })
  it('checks on launch and every six hours until disabled',()=>{
    vi.useFakeTimers()
    try{
      const check=vi.fn()
      const stop=startUpdateSchedule(check)
      vi.advanceTimersByTime(6*60*60*1000)
      expect(check).toHaveBeenCalledTimes(2)
      stop()
      vi.advanceTimersByTime(6*60*60*1000)
      expect(check).toHaveBeenCalledTimes(2)
    }finally{vi.useRealTimers()}
  })
  it('requires a configured publisher before enabling Windows auto-updates', () => {
    expect(hasTrustedUpdatePublisher('provider: generic\nurl: https://example.test/updates')).toBe(false)
    expect(hasTrustedUpdatePublisher('publisherName: null')).toBe(false)
    expect(hasTrustedUpdatePublisher('publisherName: false')).toBe(false)
    expect(hasTrustedUpdatePublisher('publisherName: ""')).toBe(false)
    expect(hasTrustedUpdatePublisher('publisherName: "Codeva Ltd."')).toBe(true)
    expect(hasTrustedUpdatePublisher('publisherName:\n  - "Codeva Ltd."\n  - "Codeva LLC"')).toBe(true)
  })

  it('requires an available Windows release with a version and electron-updater checksum', () => {
    expect(inspectCodicUpdateCatalog({ windows: { available: true, signed: true, version: '0.2.0', sha512 } }))
      .toEqual({ ready: true, version: '0.2.0', sha512 })
    expect(inspectCodicUpdateCatalog({ windows: { available: true, version: '0.2.0', sha512 } }))
      .toEqual({ready:false,version:'0.2.0',sha512})
    expect(inspectCodicUpdateCatalog({ windows: { available: false } }))
      .toEqual({ ready: false, version: null, sha512: null })
    expect(inspectCodicUpdateCatalog({ windows: { available: true, version: '0.2.0', sha512: null } }))
      .toEqual({ ready: false, version: '0.2.0', sha512: null })
    expect(inspectCodicUpdateCatalog({ windows: { available: true, version: '../latest', sha512: null } }))
      .toEqual({ ready: false, version: null, sha512: null })
  })

  it('reads the public catalog without caching and rejects an unavailable catalog safely', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      windows: { available: true, signed: true, version: '0.2.0', sha512 },
    }), { status: 200, headers: { 'content-type': 'application/json' } }))
    await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/api/v1/downloads/codic', fetcher))
      .resolves.toEqual({ ready: true, version: '0.2.0', sha512 })
    expect(fetcher).toHaveBeenCalledWith('https://api.example.test/api/v1/downloads/codic', expect.objectContaining({
      cache: 'no-store', headers: { Accept: 'application/json' },
    }))

    const failedFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 }))
    await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/api/v1/downloads/codic', failedFetch))
      .rejects.toThrow('Release catalog request failed (503).')
  })

  it.each(['<html>browser check</html>', '{}', '{"windows":{"available":true}}', '{"windows":{"available":"false"}}'])(
    'retries unexpected catalog responses instead of declaring no update: %s', async body => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(body))
      await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/catalog', fetcher))
        .rejects.toMatchObject({ statusCode: 502, message: 'The release service returned an invalid catalog.' })
    },
  )

  it('accepts an explicit unpublished Windows status', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ windows: { available: false, signed: false } }))
    await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/catalog', fetcher))
      .resolves.toEqual({ ready: false, version: null, sha512: null })
  })
})

describe('download recovery', () => {
  it.each([
    ['ERR_UPDATER_INVALID_SIGNATURE', /publisher/],
    ['ERR_CHECKSUM_MISMATCH', /integrity/],
    ['ERR_CODIC_RELEASE_CHANGED', /catalog/],
    ['ENOSPC', /disk space/],
  ] as const)('shows safe recovery for %s', (code, message) => {
    const hint = updateRecovery({code, message:'https://private.invalid/?token=private'})
    expect(hint).toMatch(message)
    expect(hint).not.toContain('private')
  })
  it('recognizes wrapped disk and digest errors without reflecting their details', () => {
    expect(updateRecovery(new Error('ENOSPC: writing private file'))).toContain('disk space')
    expect(updateRecovery(new Error('sha512 checksum mismatch: private'))).toContain('integrity')
    expect(updateRecovery({code:'ECONNRESET'})).toBeNull()
    expect(updateRecovery(null)).toBeNull()
  })
  it('rejects a late completion after an interruption, an unsigned client and changed versions', () => {
    const state = { canAutoUpdate:true, phase:'downloading' as const, latestVersion:'1.0.1' }
    expect(acceptsDownload(state, true, '1.0.1')).toBe(true)
    expect(acceptsDownload({...state,phase:'error'}, true, '1.0.1')).toBe(false)
    expect(acceptsDownload({...state,canAutoUpdate:false}, true, '1.0.1')).toBe(false)
    expect(acceptsDownload(state, false, '1.0.1')).toBe(false)
    expect(acceptsDownload(state, true, '1.0.2')).toBe(false)
  })
})

describe('release catalog validation', () => {
  it('rejects oversized catalogs with and without declared length', async () => {
    for (const declared of [true,false]) {
      const response=Response.json({windows:{available:false},padding:'x'.repeat(65536)})
      if (declared) response.headers.set('content-length','70000')
      await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/catalog',async()=>response))
        .rejects.toMatchObject({statusCode:502})
      expect(response.body?.locked).toBe(false)
    }
  })
  it('rejects misleading signed metadata and ambiguous versions', async () => {
    for (const pair of [
      {version:'01.2.3',sha512}, {version:'99999999999999999.2.3',sha512},
      {version:'1.2.3',sha512:'missing'}, {version:'1.2.3',sha512:sha512.slice(0,85)+'x=='},
    ]) {
      const response=Response.json({windows:{available:true,signed:true,...pair}})
      await expect(fetchCodicUpdateFeedReadiness('https://api.example.test/catalog',async()=>response))
        .rejects.toMatchObject({statusCode:502})
    }
  })
})

it('binds the installer name to the verified catalog before download and restart',()=>{
  const release={available:true,signed:true,version:'1.2.3',sha512,filename:'Codic Setup.exe'}
  const catalog=inspectCodicUpdateCatalog({windows:release})
  expect(catalog.ready).toBe(true)
  const matches=(url:string)=>matchesUpdateManifest(catalog,{version:release.version,files:[{url,sha512}]})
  expect(matches(release.filename)).toBe(true)
  expect(matches('Renamed.exe')).toBe(false)
  expect(stillEligible(catalog,{...catalog,filename:'Renamed.exe'})).toBe(false)
  expect(inspectCodicUpdateCatalog({windows:{...release,filename:'../Codic.exe'}}).ready).toBe(false)
})
it('labels a stalled release check as retryable',async()=>{
  const fetcher=vi.fn<typeof fetch>().mockRejectedValue(new DOMException('aborted','TimeoutError'))
  await expect(fetchCodicUpdateFeedReadiness('https://example.test/catalog',fetcher)).rejects.toMatchObject({statusCode:408})
})
