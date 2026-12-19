// Uses the same server route and updater dependency as production, with no real publisher or CDN.
import { createRequire } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const backend = createRequire(new URL('../../../backend/package.json', import.meta.url))
const express = backend('express')
const request = backend('supertest')
const desktop = createRequire(import.meta.url)
const { AppUpdater } = desktop('electron-updater/out/AppUpdater')
const { parseUpdateInfo } = desktop('electron-updater/out/providers/Provider')

test('the release service reaches the intended Windows cohorts', async t => {
  const { default: routes } = await import('../../../backend/src/routes/downloads.routes.js')
  const app = express().use('/downloads', routes)
  // Use an isolated test process. Leave no release metadata from the caller in this fixture.
  for (const name of Object.keys(process.env)) if (name.startsWith('CODEVA_CODIC_')) delete process.env[name]
  const url = 'https://example.test/setup.exe'
  Object.assign(process.env, {
    CODEVA_CODIC_PUBLIC_RELEASE:'true', CODEVA_CODIC_WINDOWS_SIGNED:'true',
    CODEVA_CODIC_WINDOWS_FILENAME:'Codic Setup 1.2.3.exe', CODEVA_CODIC_WINDOWS_VERSION:'1.2.3',
    CODEVA_CODIC_WINDOWS_SHA256:'a'.repeat(64), CODEVA_CODIC_WINDOWS_SHA512:Buffer.alloc(64,2).toString('base64'),
    CODEVA_CODIC_WINDOWS_SIZE:'300', CODEVA_CODIC_WINDOWS_URL:url,
  })
  const head = t.mock.method(globalThis, 'fetch', async (target, options) => {
    assert.equal(target,url)
    assert.equal(options.method,'HEAD')
    return new Response(null,{headers:{'Content-Length':'300'}})
  })
  const feed = '/downloads/codic/updates/latest.yml'
  const devices = ['00000000-0000-4000-8000-000010000000','00000000-0000-4000-8000-000080000000']
  for (const [percentage, expected] of [[10,[true,false]], [60,[true,true]], [100,[true,true]]]) {
    process.env.CODEVA_CODIC_WINDOWS_ROLLOUT_PERCENT = String(percentage)
    const response = await request(app).get(feed).expect(200)
    const info = parseUpdateInfo(response.text, 'latest.yml', new URL(feed,url))
    assert.equal(info.files[0].url,'Codic Setup 1.2.3.exe')
    assert.equal(info.files[0].sha512,Buffer.alloc(64,2).toString('base64'))
    const matched = await Promise.all(devices.map(id => AppUpdater.prototype.isStagingMatch.call({
      stagingUserIdPromise:{value:Promise.resolve(id)}, _logger:{info(){}},
    },info)))
    assert.deepEqual(matched,expected)
  }
  process.env.CODEVA_CODIC_WINDOWS_ROLLOUT_PERCENT = '0'
  await request(app).get(feed).expect(404)
  await request(app).get('/downloads/codic/updates/Codic%20Setup%201.2.3.exe').expect(404)
  await request(app).get('/downloads/codic/windows').expect(404)
  assert.equal(head.mock.callCount(),3)
})
