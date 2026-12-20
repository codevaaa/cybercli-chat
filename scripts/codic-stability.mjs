// Run only against the local unpacked QA build. No personal profiles, workspace or production account.
import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { cp, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir, totalmem, freemem } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const desktop = path.join(root, 'codic/desktop')
const { _electron: electron, expect } = createRequire(path.join(desktop, 'package.json'))('@playwright/test')
const extended = process.argv[2] === '--eight-hours'
const minutes = Number(process.argv[2]?.match(/^--minutes=(\d+)$/)?.[1] || 0)
assert.ok(!process.argv[2] || extended || (minutes >= 1 && minutes <= 45), 'Use --minutes=1..45 or --eight-hours on a dedicated VM.')
assert.equal(process.platform, 'win32', 'Requires an unpacked Windows QA build')
const release = process.env.CODIC_RELEASE_DIRECTORY || 'release'
const base = await realpath(tmpdir())
if (path.isAbsolute(release)) {
  assert.equal(await realpath(path.dirname(release)),base)
  assert.match(path.basename(release),/^codic-001-qa-[a-f0-9]{32}$/i)
  assert.equal(await realpath(release),path.join(base,path.basename(release)))
} else assert.match(release, /^release(?:\/winqa-[a-z0-9-]+)?$/i)
const unpacked = path.resolve(desktop, release, 'win-unpacked')
const profile = await mkdtemp(path.join(base, 'codic-stability-'))
const runtime = path.join(profile, 'runtime')
const scratch = path.join(profile, 'scratchpad')
const user = { id: 'demo-user', email: 'demo@example.test', user_metadata: {}, app_metadata: {}, aud: 'authenticated' }
const exp = Math.floor(Date.now()/1000) + (extended ? 9 * 3600 : 3600)
const token = [{alg:'HS256'}, {sub:user.id,session_id:randomUUID(),exp}, randomUUID()]
  .map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.')
let app, service
let errors = 0
const started = performance.now()
let watchdog
function armWatchdog() {
  clearTimeout(watchdog)
  // Only terminate the disposable Electron child, never another installed Codic.
  watchdog = setTimeout(() => {
    console.error('The isolated workbench stopped responding.')
    process.exitCode = 1
    app?.process().kill()
    if (service?.connected) service.disconnect()
  }, 90000)
  watchdog.unref()
}
let baseline
async function handlesFor(pids) {
  assert.ok(pids.length && pids.every(id => Number.isSafeInteger(id) && id > 0))
  const {stdout} = await promisify(execFile)('pwsh.exe', ['-NoProfile','-NonInteractive','-Command',
    '$ids = [int[]]($env:CODIC_QA_IDS.Split(",")); $p = Get-Process -Id $ids -ErrorAction Stop; ($p | Measure-Object -Property HandleCount -Sum).Sum'
  ], { env:{...process.env,CODIC_QA_IDS:pids.join(',')}, windowsHide:true, timeout:10000 })
  const count = Number(stdout.trim())
  assert.ok(Number.isSafeInteger(count) && count > 0)
  return count
}
async function sample(phase, iteration) {
  const before = performance.now()
  const {pids, ...metrics} = await app.evaluate(({app}) => {
    const processes = app.getAppMetrics()
    return {
      gpuProcesses: processes.filter(p => p.type === 'GPU').length,
      gpuProcessMb: Math.round(processes.filter(p => p.type === 'GPU').reduce((n,p) => n+p.memory.workingSetSize,0)/1024),
      gpuProcessCpu: +processes.filter(p => p.type === 'GPU').reduce((n,p) => n+p.cpu.percentCPUUsage,0).toFixed(2),
      gpuExits: process.codicQAExits,
      pids: processes.map(p => p.pid),
      processes: processes.length,
      mainResources: process.getActiveResourcesInfo().length,
      privateMb: processes.every(p => Number.isFinite(p.memory.privateBytes))
        ? Math.round(processes.reduce((total,p) => total + p.memory.privateBytes,0)/1024) : null,
      workingSetMb: Math.round(processes.reduce((total,p) => total + p.memory.workingSetSize,0)/1024),
      cpuPercent: +processes.reduce((total,p) => total + p.cpu.percentCPUUsage,0).toFixed(2),
    }
  })
  await (await app.firstWindow()).evaluate(() => document.readyState)
  metrics.roundTripMs = Math.round(performance.now() - before)
  metrics.freeHostMb = Math.round(freemem()/1048576)
  if (extended || phase !== 'turn' || iteration % 5 === 0) metrics.handles = await handlesFor(pids)
  if (phase === 'baseline') baseline = metrics
  const drift = phase === 'idle' ? Object.fromEntries(['handles','workingSetMb','privateMb','cpuPercent']
    .map(key => [key, metrics[key] == null || baseline[key] == null ? null : +(metrics[key]-baseline[key]).toFixed(2)])) : undefined
  console.log(JSON.stringify({phase,iteration,elapsedMs:Math.round(performance.now()-started), ...metrics,errors,drift}))
  assert.equal(metrics.gpuExits,0,'Unexpected graphics process exit')
  assert.ok(metrics.freeHostMb > 512 && metrics.roundTripMs < 10000, 'Low memory or unresponsive workbench')
  assert.equal(errors,0,'Renderer error or unexpected process exit')
  assert.ok(metrics.processes <= 20 && metrics.workingSetMb < 2048, 'QA resource limit reached')
}
try {
  await cp(unpacked,runtime,{recursive:true})
  const cwd = path.join(root,'backend')
  service = fork(path.join(cwd,'scripts/desktop-fixture.mjs'), [], {
    cwd, env:{...process.env, CODIC_TEST_SESSION:token}, execArgv:['--experimental-test-module-mocks'],
  })
  const [ready] = await Promise.race([
    once(service,'message',{signal:AbortSignal.timeout(45000)}),
    once(service,'exit').then(() => { throw new Error('Local service failed to start') }),
  ])
  assert.ok(Number.isInteger(ready.port) && ready.port > 0 && ready.port < 65536)
  app = await electron.launch({
    executablePath:path.join(runtime,'Codic.exe'), args:['--user-data-dir='+profile], chromiumSandbox:true,
    env:{...process.env,ELECTRON_RENDERER_URL:'',CYBERCODER_HOME:path.join(profile,'engine'),
      CODEVA_API_BASE_URL:'http://127.0.0.1:'+ready.port},
  })
  armWatchdog()
  const page = await app.firstWindow()
  console.log(JSON.stringify({version:await app.evaluate(({app})=>app.getVersion()),extended,hostMb:Math.round(totalmem()/1048576)}))
  page.setDefaultTimeout(15000)
  page.on('pageerror', () => errors++)
  page.on('crash', () => errors++)
  const active = await app.evaluate(({app,shell}) => {
    process.codicQAExits = 0
    app.on('child-process-gone', (_, d) => {
      if (d.type === 'GPU' && d.reason !== 'clean-exit') process.codicQAExits++
    })
    shell.openExternal = async () => {}
    return app.getPath('userData')
  })
  assert.equal(await realpath(active), profile)
  await page.context().route(/^https?:/,route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/auth/v1/user')) return route.fulfill({json:user,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}})
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort()
  })
  await page.locator('#root > *').first().waitFor({state:'attached'})
  const encrypted = await app.evaluate(({safeStorage},session) =>
    [...safeStorage.encryptString(JSON.stringify(session))],
    {access_token:token,refresh_token:'fixture',user,expires_at:exp,token_type:'bearer'})
  await writeFile(path.join(profile,'auth-store.bin'),Buffer.from(encrypted))
  await page.evaluate(async () => {
    await window.codic.appServer.request('config/value/write',{keyPath:'sandbox_mode',value:'read-only'})
    location.hash = '#/new'
    window.dispatchEvent(new Event('codic-config-changed'))
    window.dispatchEvent(new Event('codic-session-ready'))
  })
  await page.getByRole('button',{name:'start without a project'}).click()
  await expect(page.getByRole('combobox',{name:'Project',exact:true})).toHaveValue(/scratchpad$/i)
  assert.equal(await realpath(scratch),scratch)
  for (let i=0;i<80;i++) await writeFile(path.join(scratch,'note-'+i+'.md'),'sample line\n'.repeat(1500))
  await app.evaluate(({app}) => { app.getAppMetrics() })
  await wait(3000)
  await sample('baseline',0)
  const count = extended ? 96 : (minutes * 6 || 6)
  const start = performance.now()
  for (let i=1;i<=count;i++) {
    armWatchdog()
    if (extended) assert.ok(performance.now() - start - (i-1)*300000 < 60000, 'Soak schedule was interrupted')
    await writeFile(path.join(scratch,'current.md'),'observed-'+i)
    const matches = await page.evaluate(async ({scratch,i}) => {
      const stale = window.codic.project.search(scratch,'not-found')
      const current = window.codic.project.search(scratch,'observed-'+i)
      return Promise.all([stale,current])
    },{scratch,i})
    assert.deepEqual(matches,[[],[{file:'current.md',line:1,text:'observed-'+i}]])
    if (i % 3 === 0) {
      await app.evaluate(({powerMonitor}) => { powerMonitor.emit('suspend'); powerMonitor.emit('resume') })
    }
    await page.getByRole('textbox',{name:'Message'}).fill('Codic stability sample '+i)
    await page.getByRole('button',{name:'Submit message'}).click()
    await expect(page.locator('.cx-thread').getByText('Local sample '+i+' finished',{exact:true})).toHaveCount(1,{timeout:15000})
    const status = await page.evaluate(() => window.codic.app.getTaskManagerData())
    assert.equal(status.workspace.failures,0)
    assert.equal(status.workspace.queued + status.terminals + status.workspace.children,0)
    await sample('turn',i)
    clearTimeout(watchdog)
    await wait(Math.max(0, start + i*(extended ? 300000 : minutes ? 10000 : 2000) - performance.now()))
  }
  armWatchdog()
  await wait(3000)
  await sample('idle',count)
} finally {
  try { await app?.close() } finally {
    clearTimeout(watchdog)
    if (service?.connected) service.disconnect()
    if (path.dirname(profile) === base && /^codic-stability-[a-zA-Z0-9]{6}$/.test(path.basename(profile))) {
      await rm(profile,{recursive:true,force:true,maxRetries:4})
    }
  }
}
