import {expect} from '@playwright/test'
import {preview} from 'vite'
// Run after npm run build. Isolate the Electron profile, API and browser launch.
import { _electron as electron } from 'playwright'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, mkdir, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const profile=await mkdtemp(path.join(tmpdir(),'codic-resume-'))
const executablePath=process.platform==='win32'?path.join(profile,'runtime','electron.exe'):undefined
if(executablePath)await cp('node_modules/electron/dist',path.dirname(executablePath),{recursive:true})
const user={id:'demo',email:'fixture@example.test',user_metadata:{},app_metadata:{},aud:'authenticated'}
const part=data=>Buffer.from(JSON.stringify(data)).toString('base64url')
const token=[part({alg:'HS256'}),part({sub:user.id,exp:Math.floor(Date.now()/1000)+3600}),part('fixture')].join('.')
let ticket='k'.repeat(43)
let challenge,app,page,exchanges=0,syncs=0
const server=createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json')
  if(req.url==='/api/v1/codic/auth-handoffs/redeem'){
    let raw=''
    for await(const chunk of req)raw+=chunk
    const body=JSON.parse(raw)
    if(exchanges || body.ticket!==ticket || createHash('sha256').update(body.verifier).digest('base64url')!==challenge){
      res.writeHead(410);res.end('{}');return
    }
    exchanges++
    res.end(JSON.stringify({session:{access_token:token,refresh_token:'fixture-refresh'}}));return
  }
  if(req.url==='/api/v1/auth/sync' && req.headers.authorization==='Bearer '+token){
    syncs++
    res.end(JSON.stringify({banned:false,plan:'free'}));return
  }
  res.writeHead(404);res.end('{}')
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const api='http://127.0.0.1:'+server.address().port
const web=await preview({configFile:false,build:{outDir:'dist/renderer'},preview:{host:'127.0.0.1',port:0}})
const renderer='http://127.0.0.1:'+web.httpServer.address().port
async function start(...args){
  app=await electron.launch({executablePath,args:[process.cwd(),'--user-data-dir='+profile,...args],env:{
    ...process.env,ELECTRON_RENDERER_URL:renderer,CYBERCODER_HOME:path.join(profile,'engine'),CODEVA_API_BASE_URL:api,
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
const login=async()=>{
  await page.waitForFunction(()=>document.querySelector('.cx-shell-host'))
  await page.evaluate(()=>{location.hash='#/login'})
  await page.locator('.cx-login').waitFor()
}
const button=name=>page.locator('.cx-login').getByRole('button',{name,exact:true})
const link=async()=>new URL(await app.evaluate(()=>globalThis.links.at(-1)))
try{
  await start()
  await login()
  await button('Create account').click()
  await button('Cancel sign-in').waitFor()
  await button('Reopen browser').click()
  const signup=await link()
  assert.equal(signup.pathname,'/auth/signup')
  assert.equal(signup.searchParams.get('redirect'),'codic')
  await button('Cancel sign-in').click()
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  const url=await link()
  assert.equal(url.pathname,'/auth/login')
  challenge=url.searchParams.get('challenge')
  assert.notEqual(challenge,signup.searchParams.get('challenge'))
  await app.close()
  await start()
  await login()
  await button('Paste sign-in link').waitFor()
  await mkdir('test-results',{recursive:true})
  await page.screenshot({path:'test-results/resume.png'})
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),false)
  await app.evaluate(({app},uri)=>app.emit('second-instance',{},['Codic.exe',uri],''),'codic://auth/callback?ticket='+ticket)
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(exchanges,1)
  assert.ok(syncs>=1)
  assert.equal(await page.evaluate(()=>window.codic.auth.hasPendingSignIn()),false)
  assert.equal((await readFile(path.join(profile,'auth-store.bin'))).includes('fixture-refresh'),false)
  await app.close()
  await start()
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  await page.evaluate(()=>window.codic.auth.removeItem('codic-auth'))
  assert.equal(await page.evaluate(()=>window.codic.auth.isSignedIn()),false)
  // A callback can also be the first argument on a fresh app launch.
  await login()
  await button('Continue with Codeva').click()
  await button('Cancel sign-in').waitFor()
  challenge=(await link()).searchParams.get('challenge')
  await app.close()
  ticket='z'.repeat(43)
  exchanges=0
  syncs=0
  await start('codic://auth/callback?ticket='+ticket)
  await expect.poll(()=>page.evaluate(()=>window.codic.auth.isSignedIn()),{timeout:8000}).toBe(true)
  assert.equal(exchanges,1)
  assert.ok(syncs>=1)
  assert.equal(await page.evaluate(()=>window.codic.auth.hasPendingSignIn()),false)
  console.log('Signup, cancel, restart, second-instance and cold-start callbacks, stored session and sign-out passed')
} catch(error){
  console.log('Fixture state',exchanges,syncs,await page?.evaluate(()=>[location.pathname.slice(-50),location.hash,document.body.innerText.slice(0,220)]).catch(()=>null))
  throw error
} finally {
  await app?.close().catch(()=>{})
  web.httpServer.close()
  server.close()
  if(path.dirname(profile)===path.resolve(tmpdir()) && /^codic-resume-[a-zA-Z0-9]{6}$/.test(path.basename(profile)))
    await rm(profile,{recursive:true,force:true,maxRetries:4})
}
