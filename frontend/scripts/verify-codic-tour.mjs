// Run after vite build. Serve only the local bundle and a closed release catalog.
import { chromium } from '../../backend/node_modules/playwright/index.mjs'
import { preview } from 'vite'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'

const output=fileURLToPath(new URL('../../codic/desktop/release/preview/web/',import.meta.url))
await mkdir(output,{recursive:true})
const server=await preview({preview:{port:0,host:'127.0.0.1'}})
const url='http://127.0.0.1:'+server.httpServer.address().port
let browser
try{
  browser=await chromium.launch({headless:true,channel:process.platform==='win32'?'msedge':undefined})
  const page=await browser.newPage()
  const errors=[]
  page.setDefaultTimeout(7000)
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>localStorage.setItem('cookie-consent','{}'))
  await page.route('**/*',route=>{
    const target=new URL(route.request().url())
    if(target.pathname.endsWith('/downloads/codic')) return route.fulfill({json:{}})
    return target.origin===url ? route.continue() : route.abort()
  })
  for(const width of [1360,1024,768,390,320]){
    await page.setViewportSize({width,height:900})
    await page.goto(url+'/codic')
    const tour=page.locator('#codic-tour')
    await tour.waitFor()
    await page.evaluate(()=>document.fonts.ready)
    if([1360,390].includes(width)) await page.screenshot({path:path.join(output,'launch-'+width+'.png')})
    for(const name of ['Providers','Skills','Parallel agents','Mini & Pets','Browser','Review edits']){
      await tour.getByRole('button',{name,exact:true}).click()
      if(name==='Providers') await tour.getByRole('button',{name:'3 Config'}).click()
      if(name==='Skills') await tour.getByRole('button',{name:'accessibility'}).click()
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflows at '+width)
      if(width===1360 && ['Providers','Skills'].includes(name)) await tour.screenshot({path:path.join(output,name+'.png')})
    }
  }
  assert.deepEqual(errors,[])
  console.log('Verified Codic walkthrough at 5 viewport widths in',output)
}finally{
  await browser?.close()
  await server.close()
}
