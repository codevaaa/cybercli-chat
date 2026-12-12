// Run from frontend/ with the backend and Codic desktop development dependencies installed.
// Supabase, settings and model responses are fixtures. Account, profile, usage and devices run against Express and MongoDB.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const { chromium } = createRequire(new URL('../../codic/desktop/package.json', import.meta.url))('playwright')
const shots = await mkdtemp(path.join(tmpdir(), 'codic-account-'))
const backend = fileURLToPath(new URL('../../backend/', import.meta.url))
const fixture = fork(path.join(backend, 'scripts/desktop-fixture.mjs'), [], { cwd: backend, execArgv: ['--experimental-test-module-mocks'] })
let server, browser
try {
  const [ready] = await Promise.race([
    once(fixture, 'message', { signal: AbortSignal.timeout(40_000) }),
    once(fixture, 'exit').then(() => { throw new Error('The desktop fixture exited early.') }),
  ])
  const api = 'http://127.0.0.1:' + ready.port + '/api/v1'
  const headers = { Authorization: 'Bearer demo-session', 'Content-Type': 'application/json' }
  const post = async (route, data) => {
    const result = await fetch(api + route, { headers, method: 'POST', body: JSON.stringify(data) })
    assert.equal(result.status, 200)
    return result.text()
  }
  await post('/codic/devices', { deviceId: randomUUID(), platform: 'windows', displayName: 'Workshop PC', appVersion: '0.2.0' })
  const turn = await post('/codic/turns', {
    model: 'auto', messages: [{ role: 'user', content: 'Inspect project.' }],
    tools: [{ type: 'function', function: { name: 'write_file', parameters: { type: 'object', properties: {} } } }],
  })
  assert.match(turn, /"type":"usage"/)
  process.env.VITE_API_URL = '/api/v1'
  server = await createServer({ server: { host: '127.0.0.1', port: 0, proxy: { '/api/v1': new URL(api).origin } } })
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ channel: process.env.CODIC_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined) })
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => localStorage.setItem('cookie-consent', '{}'))
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/src/lib/supabase.js') return route.fulfill({ contentType: 'application/javascript', body: `
      export const supabase = { auth: {
        getSession: async () => ({data:{session:{access_token:'demo-session',user:{id:'demo-user'}}}}),
        onAuthStateChange: () => ({ data: { subscription: {} } }),
      }}
    ` })
    if (url.pathname === '/api/v1/auth/sync') return route.fulfill({ json: { banned: false } })
    if (url.pathname === '/api/v1/settings') return route.fulfill({ json: {} })
    if (url.pathname.startsWith('/api/v1/coder/profiles/') && route.request().headers().authorization) errors.push('Public request included authorization')
    return route.continue()
  })
  page.setDefaultTimeout(12_000)
  await page.goto(origin + '/codic/account')
  await page.getByText('Workshop PC').waitFor()
  await page.getByRole('button', { name: 'Codic', exact: true }).click()
  await page.getByText('18', { exact: true }).first().waitFor()
  const event={eventId:randomUUID(),provider:'workbench',model:'local-a',inputTokens:37,outputTokens:5}
  for(const accepted of [true,false]) assert.equal(JSON.parse(await post('/codic/direct-usage',event)).accepted,accepted)
  await page.getByRole('button',{name:'Custom APIs'}).click()
  await page.getByRole('rowheader',{name:/local-a/}).waitFor()
  await page.getByText('42',{exact:true}).first().waitFor()
  await page.screenshot({path:path.join(shots,'direct-usage.png')})
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Clear synced usage'}).click()
  await page.getByText('No requests recorded for this period.').waitFor()
  await page.getByRole('button',{name:'Codic',exact:true}).click()
  await page.getByText('18',{exact:true}).first().waitFor()
  await page.getByRole('button', { name: 'Edit profile' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Avery Cole')
  await page.getByLabel('Username', { exact: true }).fill('avery_c')
  const toggle = page.getByRole('switch')
  assert.equal(await toggle.isChecked(), false)
  await toggle.check()
  await page.screenshot({ path: path.join(shots, 'profile.png') })
  await page.getByRole('button', { name: 'Finish' }).click()
  await page.getByRole('link', { name: '@avery_c' }).waitFor()
  await page.screenshot({ path: path.join(shots, 'account.png') })
  await page.setViewportSize({ width: 375, height: 840 })
  assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await page.screenshot({ path: path.join(shots, 'mobile.png'), fullPage: true })
  await page.getByRole('link', { name: '@avery_c' }).click()
  await page.getByRole('heading', { name: 'Avery Cole', level: 1 }).waitFor()
  await page.goBack()
  await page.getByRole('button', { name: 'Edit profile' }).click()
  await toggle.uncheck()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByText('@avery_c · Private').waitFor()
  assert.equal((await fetch(api + '/coder/profiles/avery_c')).status, 404)
  const own = await (await fetch(api + '/coder/profile', { headers })).json()
  assert.equal(own.profile.revision, 2)
  assert.equal(own.profile.isPublic, false)
  assert.deepEqual(errors, [])
  console.log('Verified usage, devices, public profile, privacy and mobile layout. Screens in', shots)
} finally {
  await browser?.close()
  await server?.close()
  if (fixture.connected) fixture.disconnect()
}
