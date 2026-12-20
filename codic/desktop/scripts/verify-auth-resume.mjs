import {startBrowserFixture} from '../../../frontend/scripts/codic-browser-fixture.mjs'
import {expect} from '@playwright/test'
import {preview} from 'vite'
// Run after npm run build. Isolate the Electron profile, API and browser launch.
import { _electron as electron } from 'playwright'
import { execFileSync, fork } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, readFile, mkdir, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const profile=await mkdtemp(path.join(tmpdir(),'codic-resume-'))
const installer=process.argv.includes('--installer')
const packaged=installer||process.argv.includes('--packaged')
const runtime=path.join(profile,'runtime')
const executablePath=process.platform==='win32'?path.join(runtime,packaged?'Codic.exe':'electron.exe'):undefined
if(packaged&&!executablePath)throw Error('The packaged test requires Windows.')
const user={id:'demo-user',email:'demo@example.test',user_metadata:{},app_metadata:{},aud:'authenticated'}
const part=data=>Buffer.from(JSON.stringify(data)).toString('base64url')
const token=[part({alg:'HS256'}),part({sub:user.id,session_id:randomUUID(),exp:Math.floor(Date.now()/1000)+3600}),part(randomUUID())].join('.')
let app,page,web,api,renderer,fixture
let browser
async function start(...args){
  app=await electron.launch({executablePath,args:[...(packaged?[]:[process.cwd()]),'--user-data-dir='+profile,...args],env:{
    ...process.env,ELECTRON_RENDERER_URL:renderer||'',CYBERCODER_HOME:path.join(profile,'engine'),CODEVA_API_BASE_URL:api,
  }})
  await app.evaluate(({shell})=>{
    globalThis.links=[]
    shell.openExternal=async link=>{ globalThis.links.push(link) }
  })
  await app.context().route(/^https?:/,route=>{
    const url=new URL(route.request().url())
    if(url.origin===renderer)return route.continue()
    if(url.pathname.endsWith('/auth/v1/user'))return route.fulfill({json:user,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}})
    if(url.protocol==='https:' || url.protocol==='http:')return route.abort()
    return route.continue()
  })
  page=await app.firstWindow()
  page.setDefaultTimeout(8000)
  await page.waitForFunction(()=>window.codic?.auth!==undefined)
}
async function forceExpiry(change) {
  const stored=await page.evaluate(async()=>JSON.parse(await window.codic.auth.getItem('codic-auth')))
  const encrypted=await app.evaluate(({safeStorage},session)=>[...safeStorage.encryptString(JSON.stringify(session))],{...stored,...change,expires_at:1})
  await writeFile(path.join(profile,'auth-store.bin'),Buffer.from(encrypted))
}
const login=async()=>{
  await page.waitForFunction(()=>document.querySelector('.cx-shell-host'))
  await page.evaluate(()=>{location.hash='#/login'})
  await page.locator('.cx-login').waitFor()
}
const button=name=>page.locator('.cx-login').getByRole('button',{name,exact:true})
const link=async()=>new URL(await app.evaluate(()=>globalThis.links.at(-1)))
try{
  const release=path.resolve(process.env.CODIC_RELEASE_DIRECTORY||'release')
  if(installer){
    const {version}=JSON.parse(await readFile('package.json','utf8'))
    const file=path.join(release,'Codic Setup '+version+'.exe')
    const digest=createHash('sha256').update(await readFile(file)).digest('hex')
    assert.equal((await readFile(file+'.sha256','utf8')).trim(),digest+' *'+path.basename(file))
    // Verify the exact NSIS payload without replacing an installed app or its protocol handler.
    execFileSync('7z',['e',file,'$PLUGINSDIR\\app-64.7z','-o'+profile,'-y'],{windowsHide:true})
    execFileSync('7z',['x',path.join(profile,'app-64.7z'),'-o'+runtime,'-y'],{windowsHide:true})
    console.log('Verified installer checksum and extracted Windows payload',version)
  }else if(executablePath){
    await cp(packaged?path.join(release,'win-unpacked'):'node_modules/electron/dist',runtime,{recursive:true})
  }
  const backend=path.resolve('../../backend')
  fixture=fork(path.join(backend,'scripts/desktop-fixture.mjs'),[],{
    cwd:backend,execArgv:['--experimental-test-module-mocks'],env:{...process.env,CODIC_TEST_SESSION:token}
  })
  const [ready]=await Promise.race([once(fixture,'message',{signal:AbortSignal.timeout(45000)}),once(fixture,'exit').then(()=>{throw Error('Backend fixture stopped')})])
  assert.ok(Number.isInteger(ready.port))
  api='http://127.0.0.1:'+ready.port
  browser=await startBrowserFixture(api,token)
  if(!packaged){
    web=await preview({configFile:false,build:{outDir:'dist/renderer'},preview:{host:'127.0.0.1',port:0}})
    renderer='http://127.0.0.1:'+web.httpServer.address().port
  }
  await start()
  const welcome=page.locator('.cx-welcome')
  await welcome.getByRole('checkbox').check()
  await welcome.getByRole('button',{name:'Agree and continue'}).click()
  const next=welcome.getByRole('button',{name:'Continue',exact:true})
  await next.click()
  await next.click()
  await welcome.getByRole('button',{name:'Start coding'}).click()
  await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('#/new')
  await login()
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  const oldCallback=await browser.issue(await link())
  const oldTicket=new URL(oldCallback).searchParams.get('ticket')
  const oldSession=await page.evaluate(ticket=>window.codic.auth.redeemHandoff(ticket),oldTicket)
  await button('Cancel sign-in').click()
  assert.equal(await page.evaluate(([ticket,session])=>window.codic.auth.finishHandoff(ticket,JSON.stringify(session)),[oldTicket,oldSession]),false)
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),false)
  await button('Create account').click()
  await button('Cancel sign-in').waitFor()
  const beforeRestart=await link()
  await app.close()
  await start()
  await page.locator('.cx-login').waitFor()
  const pending=await page.evaluate(()=>window.codic.auth.pendingSignInDetails())
  assert.equal(pending.intent,'signup')
  assert.deepEqual(Object.keys(pending).sort(),['code','expiresAt','intent'])
  assert.equal(pending.code,beforeRestart.searchParams.get('challenge').slice(0,8))
  await button('Reopen browser').click()
  const signup=await link()
  assert.equal(signup.searchParams.get('challenge'),beforeRestart.searchParams.get('challenge'))
  assert.ok(Number(signup.searchParams.get('port')) >= 1024)
  assert.equal(signup.pathname,'/auth/signup')
  assert.equal(signup.searchParams.get('redirect'),'codic')
  await button('Cancel sign-in').click()
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  const url=await link()
  assert.equal(url.pathname,'/auth/login')
  const challenge=url.searchParams.get('challenge')
  assert.notEqual(challenge,signup.searchParams.get('challenge'))
  await app.close()
  await start()
  await page.locator('.cx-login').waitFor()
  await button('Paste sign-in link').waitFor()
  await mkdir('test-results',{recursive:true})
  await page.screenshot({path:'test-results/resume.png'})
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),false)
  await app.evaluate(({app},uri)=>app.emit('second-instance',{},['Codic.exe',uri],''),await browser.issue(url))
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(await page.evaluate(async()=> (await window.codic.api.syncAccount()).banned),false)
  assert.equal(await page.evaluate(()=>window.codic.auth.hasPendingSignIn()),false)
  await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('#/new')
  await page.evaluate(()=>window.codic.app.configureDiagnostics('start'))
  const snapshot=await page.evaluate(()=>window.codic.app.getTaskManagerData())
  assert.equal(snapshot.recording,true)
  assert.equal(snapshot.workspace.slots,6)
  assert.equal(snapshot.samples.length,1)
  assert.ok(snapshot.samples[0].processes>0)
  assert.ok(snapshot.samples[0].privateMb===null || snapshot.samples[0].privateMb>0)
  await page.evaluate(()=>window.codic.app.configureDiagnostics('erase'))
  assert.equal((await page.evaluate(()=>window.codic.app.getTaskManagerData())).samples.length,0)
  // Force expiry while running and exercise the real main-process rotation
  // and encrypted storage against the isolated backend.
  await app.evaluate(()=>{
    const request = globalThis.fetch
    globalThis.refreshCalls = 0
    globalThis.fetch = async (url, init) => {
      if (!String(url).endsWith('/codic/session/refresh')) return request(url, init)
      globalThis.refreshCalls++
      const { device, refresh_token } = JSON.parse(init.body)
      if (!device?.deviceId || !refresh_token?.startsWith('codic1.')) return Response.json({}, {status:400})
      return request(url, init)
    }
  })
  await forceExpiry({access_token:'expired'})
  await page.evaluate(async()=>{
    await Promise.all([window.codic.api.syncAccount(), window.codic.api.syncAccount()])
  })
  assert.equal(await app.evaluate(()=>globalThis.refreshCalls),1)
  assert.equal((await readFile(path.join(profile,'auth-store.bin'))).includes('demo-refresh'),false)
  await app.close()
  await start()
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.ok(await page.evaluate(async()=>JSON.parse(await window.codic.auth.getItem('codic-auth')).refresh_token.startsWith('codic1.')))
  assert.equal(await page.evaluate(async()=> (await window.codic.api.syncAccount()).banned),false)
  // A permanent expiration keeps only the active text for the same verified account.
  await page.evaluate(()=>{location.hash='#/new'})
  const composer=page.locator('textarea.cx-composer-input:visible').first()
  await composer.fill('Recover this unsent draft')
  await app.evaluate((_,user)=>{
    const request=globalThis.fetch
    globalThis.fetch=async(url,init)=>{
      if(String(url).endsWith('/coder/account')) return Response.json({user}) // Deliberately omit limits to exercise partial account responses.
      return request(url,init)
    }
  },user)
  await forceExpiry({})
  await page.evaluate(async()=>{
    await window.codic.api.syncAccount().catch(()=>{})
  })
  await page.locator('.cx-login').waitFor()
  assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).some(k=>k.startsWith('codic-draft-'))),false)
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  if (process.argv.includes('--published-web')) {
    const {verifyGoogleReturn}=await import('../../../frontend/scripts/codic-google-return.mjs')
    await verifyGoogleReturn(await link(),api,token,user,process.argv.includes('--relay'))
  } else await browser.issue(await link(),{direct:true})
  await expect.poll(()=>page.evaluate(()=>location.hash)).toBe('#/new')
  await page.getByRole('button',{name:'Restore draft'}).click()
  await expect.poll(()=>composer.inputValue()).toBe('Recover this unsent draft')
  assert.equal(await page.evaluate(()=>window.codic.auth.draftRecovery('available')),null)
  await app.close()
  await start()
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(await page.evaluate(async()=> (await window.codic.api.syncAccount()).banned),false)
  await page.evaluate(()=>window.codic.auth.removeItem('codic-auth'))
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),false)
  // Block local network access, finish email sign-in in the browser and
  // require server pickup, encrypted persistence and an explicit receipt.
  await login()
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  const fallback=await link()
  const code=fallback.searchParams.get('challenge').slice(0,8)
  await page.locator('.cx-login').getByText(code,{exact:true}).waitFor()
  await app.close()
  await start()
  await page.locator('.cx-login').getByText(code,{exact:true}).waitFor()
  // An old tab must not stop the current pickup watcher.
  await page.evaluate(ticket=>window.codic.auth.redeemHandoff(ticket).then(()=>{throw Error('Accepted stale ticket')},()=>{}),oldTicket)
  await browser.issue(fallback,{relay:true})
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),true)
  await app.close()
  await start()
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(await page.evaluate(async()=> (await window.codic.api.syncAccount()).banned),false)
  console.log('Blocked loopback, browser confirmation, server pickup, saved receipt and restart passed')
  await page.evaluate(()=>window.codic.auth.removeItem('codic-auth'))
  // A callback can also be the first argument on a fresh app launch.
  await login()
  await button('Create account').click()
  await button('Cancel sign-in').waitFor()
  const coldStart=await browser.issue(await link())
  await app.close()
  await start(coldStart)
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(await page.evaluate(async()=> (await window.codic.api.syncAccount()).banned),false)
  assert.equal(await page.evaluate(()=>window.codic.auth.hasPendingSignIn()),false)
  console.log('Signup, cancel, restart, browser receipt, second-instance and cold-start callbacks, forced expiry, rotation, same-account draft recovery, stored session and sign-out passed')
} catch(error){
  console.log('Fixture state',await page?.evaluate(()=>[location.pathname.slice(-50),location.hash,document.body.innerText.slice(0,220)]).catch(()=>null))
  throw error
} finally {
  await app?.close().catch(()=>{})
  await browser?.close()
  web?.httpServer.close()
  if(fixture?.connected)fixture.disconnect()
  if(path.dirname(profile)===path.resolve(tmpdir()) && /^codic-resume-[a-zA-Z0-9]{6}$/.test(path.basename(profile)))
    await rm(profile,{recursive:true,force:true,maxRetries:4})
}
