import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'
const { chromium } = createRequire(new URL('../../codic/desktop/package.json', import.meta.url))('playwright')
const shots = await mkdtemp(path.join(tmpdir(), 'codeva-public-'))
console.log(shots)
process.env.VITE_API_URL='/api/v1'
const server = await createServer({ server: { hmr:false,watch:null, host:'127.0.0.1', port:0 } })
let browser
try {
  await server.listen()
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:process.env.CODIC_BROWSER || (process.platform==='win32'?'msedge':undefined)})
  const page=await browser.newPage({reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  await page.addInitScript(()=>localStorage.setItem('cookie-consent','{}'))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.abort()
    if(url.pathname==='/src/lib/supabase.js')return route.fulfill({contentType:'application/javascript',body:'export const supabase={auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}'})
    if(!url.pathname.startsWith('/api/'))return route.continue()
    const fixtures={
      careers:route.request().method()==='GET'?{roles:[{slug:'general',title:'General interest',description:'A sample listing'}]}:{received:true},
      status:{timestamp:new Date().toISOString(),overall:'unknown',clusters:[{provider:'example',name:'Example',configured:true,probe:'model_catalog_reachable'}]},
      models:{models:[{provider:'Example',name:'Sample',id:'example/test'}]},editor:{downloads:[]}
    }
    return route.fulfill({json:fixtures[url.pathname.split('/').pop()]||{}})
  })
  const legal=['terms-of-service','legal/consumer-terms','legal/commercial-terms','privacy-policy','cookie-policy','gdpr','legal/aup','responsible-disclosure-policy','trust']
  for(const slug of ['','auth/login','help','usage-limit-best-practices','about','downloads','chrome-extension','vscode-extension','providers','madhav','ravan','careers','careers/general','careers/general/apply','blog/testing-agent-workflows',...legal]){
    console.log(slug)
    await page.setViewportSize({width:1360,height:860})
    await page.goto(origin+'/'+slug,{waitUntil:'domcontentloaded'})
    const selector=slug===''?'.desk-story h1':legal.includes(slug)?'.policy-tip':slug.startsWith('blog/')?'article h1, h1':slug==='auth/login'?'.auth-computer':'.at-intro h1'
    await page.locator(selector).first().waitFor()
    if(slug===''){
      for (const [name,path] of [['Code','/codic'],['Browse','/chrome-extension'],['Chat','/chat']]) {
        await page.locator('.desk-controls').getByRole('button',{name,exact:true}).click()
        assert.equal(await page.locator('.desk-button').first().getAttribute('href'),path)
        assert.equal(await page.locator('.desk-stage').getAttribute('data-mode'),name)
      }
    }
    if(slug==='chrome-extension'){
      await page.getByRole('button',{name:'Writing review'}).click()
      await page.locator('figure img').evaluate(img=>img.decode())
      const [bundle]=await Promise.all([page.waitForEvent('download'),page.locator('a[download][href$=".zip"]').click()])
      const manifest=JSON.parse(await readFile(new URL('../../chrome-extension/manifest.json',import.meta.url),'utf8'))
      const filename='codic-extension-'+manifest.version+'.zip'
      assert.equal(bundle.suggestedFilename(),filename)
      const hash=createHash('sha256').update(await readFile(await bundle.path())).digest('hex')
      const summary=await readFile(new URL('../public/releases/'+filename+'.sha256',import.meta.url),'utf8')
      assert.equal(summary.trim(),hash+'  '+filename)
    }
    if(slug==='help'){
      await page.getByLabel('Search help').fill('microphone')
      assert.ok(await page.locator('.at-section details').count()>0)
    }
    if(slug==='providers'){
      await page.waitForURL('**/status#providers')
      await page.waitForFunction(()=>document.querySelector('#providers')?.getBoundingClientRect().top<innerHeight)
      await page.getByLabel('Find a provider or model').fill('example/test')
      await page.locator('#providers summary').click()
      await page.getByText('Sample',{exact:true}).waitFor()
    }
    if(slug==='careers/general/apply'){
      await page.locator('[name=name]').fill('Test applicant')
      await page.locator('[name=email]').fill('applicant@example.test')
      await page.locator('[name=note]').fill('I implemented a small accessibility improvement.')
      await page.locator('[name=consent]').check()
      await page.getByRole('button',{name:'Submit application'}).click()
      await page.getByText('Application received',{exact:true}).waitFor()
    }
    for(const width of [1360,390]){
      await page.setViewportSize({width,height:840})
      await page.waitForTimeout(180)
      const delta=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
      if(delta>1)errors.push(slug+' overflow '+delta+' at '+width)
      if(['','auth/login','downloads','chrome-extension','about','providers','legal/aup','help'].includes(slug))
        await page.screenshot({path:path.join(shots,slug.replace('/','-')+width+'.png')})
    }
  }
  assert.deepEqual(errors,[])
  console.log('Public routes passed.')
} finally {await browser?.close();await server.close()}
