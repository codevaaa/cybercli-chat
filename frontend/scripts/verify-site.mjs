import {matchPath} from 'react-router-dom'
import {createRequire} from 'node:module'
import {preview} from 'vite'
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {chromium}=createRequire(new URL('../../codic/desktop/package.json',import.meta.url))('playwright')
const out=resolve('dist','preview-site')
await mkdir(out,{recursive:true})
const entries=[...(await readFile('src/App.jsx','utf8')).matchAll(/<Route path="([^"]+)" element=\{(.+)\} \/>/g)]
const urls=entries.filter(m=>m[1]!=='*'&&!m[2].includes('Navigate')).map(m=>m[1].replace(':threadId?','demo').replace(':username','demo').replace(':projectId','demo').replace(':slug',m[1].includes('docs')?'changelog':'voice-chat').replace('*','demo'))
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const origin='http://127.0.0.1:'+server.httpServer.address().port
let browser
try{
  browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined})
  const report=[]
  const run=async(width,paths)=>{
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
    for(const path of paths){
      errors.length=0
      try{
        await page.goto(origin+path,{waitUntil:'domcontentloaded'})
        await page.waitForSelector('#site-content > :not([role="status"])',{state:'attached'})
        await page.waitForTimeout(240)
        if(entries.some(m=>m[2].includes('ProtectedRoute') && m[1].split('/')[1]===path.split('/')[1]) && path!=='/codic' && !path.startsWith('/codic/u/')){
          await page.waitForURL(u=>u.pathname==='/auth/login')
          assert.equal(new URL(page.url()).searchParams.get('next')||'/chat',path)
        }
        if(path==='/'){
          await page.getByRole('button',{name:'Code',exact:true}).click()
          await page.getByRole('heading',{name:/Your project/}).waitFor()
          await page.getByRole('button',{name:'Browse',exact:true}).click()
          await page.getByRole('heading',{name:/Read closely/}).waitFor()
          await page.getByRole('button',{name:'Chat',exact:true}).click()
          await page.getByLabel('Search pages').click()
          await page.getByLabel('Search the site').fill('Codic')
          await page.locator('dialog a[href="/codic"]').waitFor()
          await page.keyboard.press('Escape')
          if(width<768){
            await page.getByLabel('Navigation',{exact:true}).click()
            await page.locator('.cv-bar nav a[href="/auth/login"]').waitFor()
            await page.keyboard.press('Escape')
          }
        }
        if(path==='/'){
          await page.getByRole('button',{name:'Design',exact:true}).click()
          await page.getByText('How should a dashboard look before the first project?').waitFor()
          await page.locator('.cv-footer').screenshot({path:resolve(out,'footer-'+width+'.png')})
          await page.locator('.cv-footer button').click()
          await page.waitForFunction(()=>window.scrollY===0)
          await page.waitForFunction(()=>{
            const el=document.querySelector('.cv-orbit')
            return el?.getContext('2d').getImageData(el.width/2,el.height/2,1,1).data[3]>0
          })
        }
        if(path==='/kali-kal'){
          await page.getByRole('checkbox').first().check()
          await page.getByRole('button',{name:'Recovery',exact:true}).click()
          await page.getByRole('checkbox').last().check()
          const file=decodeURIComponent(await page.locator('.kk-sheet a').getAttribute('href'))
          assert.equal(file.split('[x]').length-1,2)
        }
        const state=await page.evaluate(()=>({loaded:location.pathname,overflow:document.documentElement.scrollWidth-innerWidth,title:document.querySelector('h1')?.innerText?.slice(0,65),fallback:/Something went wrong|Unexpected Application Error/.test(document.body.innerText)}))
        if(state.loaded===path && /^[/a-zA-Z0-9_-]+$/.test(path)) await page.screenshot({path:resolve(out,(path.slice(1).replaceAll('/','-')||'home')+'-'+width+'.png')})
        const related = await page.locator('.cv-related a[href^="/"]').evaluateAll(links=>links.map(link=>link.pathname))
        for(const href of related) {
          if(!entries.some(([,route])=>route!=='*' && matchPath(route,href))) errors.push('Unknown related page '+href)
        }
        report.push({path,width,...state,errors:[...errors]})
      }catch(e){report.push({path,width,errors:[...errors,e.message.slice(0,120)]})}
    }
    await page.close()
  }
  const jobs=[...urls]
  await Promise.all([run(1360,jobs.filter((_,i)=>i%2===0)),run(1360,jobs.filter((_,i)=>i%2===1)),run(390,urls)])
  await writeFile(resolve(out,'routes.json'),JSON.stringify(report,null,2))
  const fail=report.filter(r=>r.errors.length||r.overflow>1||r.fallback)
  console.log(entries.length,urls.length,report.length,JSON.stringify(fail))
  assert.ok(urls.length>70)
  assert.equal(fail.length,0)
}finally{
  await browser?.close()
  server.httpServer.close()
}
