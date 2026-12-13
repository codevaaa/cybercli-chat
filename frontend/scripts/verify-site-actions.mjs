import {createRequire} from 'node:module'
import {preview} from 'vite'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {chromium}=createRequire(new URL('../../codic/desktop/package.json',import.meta.url))('playwright')
const out=resolve('dist','preview-site')
await mkdir(out,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:4398}})
const origin='http://127.0.0.1:'+server.httpServer.address().port
let browser
try{
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined})

  const run=async(width)=>{
    const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce'})
    page.setDefaultTimeout(6000)
    await page.addInitScript(()=>localStorage.setItem('cookie-consent','{}'))
    await page.route('**/*',route=>{
      const u=new URL(route.request().url())
      if(u.origin!==origin) return route.abort()
      if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Offline fixture'}})
      return route.continue()
    })
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    const button=name=>page.getByRole('button',{name,exact:true})
    const shot=name=>page.screenshot({path:resolve(out,name+'-'+width+'.png')})
    await page.goto(origin+'/codic')
    const bar=page.locator('.cv-bar')
    assert.equal(await bar.locator('nav button').count(),0)
    await bar.locator('nav a[href="/workspace"]').waitFor({state:'attached'})
    assert.equal(await bar.locator('.cv-login').getAttribute('href'),'/auth/login?next=%2Fcodic%2Faccount')
    assert.equal(await bar.locator('.cv-pill').getAttribute('href'),'/auth/signup?next=%2Fcodic%2Faccount')
    await button('Review a diff').click()
    await page.getByLabel('Use parallel helpers').check()
    assert.match(await page.locator('.codic-draft p').innerText(),/^\/swarm Review/)
    await page.locator('.codic-first').screenshot({path:resolve(out,'first-task-'+width+'.png')})
    await page.goto(origin+'/council-mode')
    await button('Engineering').click()
    await page.getByText('Saptarishi',{exact:true}).waitFor()
    assert.equal(await page.locator('.council-page a').getAttribute('href'),'/chat?mode=council')
    await shot('council-example')
    await page.goto(origin+'/upgrade')
    await button('Team & Enterprise').click()
    await page.locator('#up-plan-team').click()
    await page.locator('#up-standard').fill('151')
    assert.ok(await button('Sign up to continue').isDisabled())
    await page.locator('#up-standard').fill('4')
    await page.locator('#up-premium').fill('2')
    assert.match(await page.locator('.up-total').innerText(),/6 seats/)
    await shot('quote')
    await button('Sign up to continue').click()
    await page.waitForURL('**/auth/signup?*')
    const next=new URL(new URL(page.url()).searchParams.get('next'),origin)
    assert.equal(next.pathname,'/upgrade')
    assert.equal(next.searchParams.get('standard'),'4')
    assert.equal(next.searchParams.get('premium'),'2')
    for(const path of ['/features','/developers','/docs']){
      await page.goto(origin+path)
      await page.locator('.cv-related a').first().waitFor()
      assert.ok(await page.locator('.cv-related a').count()>=6)
    }
    assert.deepEqual(errors,[])
    await page.close()
  }
  await Promise.all([run(1360),run(390)])
  console.log('Codic, Council and checkout handoff passed')
}finally{
  await browser?.close()
  server.httpServer.close()
}
