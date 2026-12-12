import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'vite'
const { chromium } = createRequire(new URL('../../codic/desktop/package.json', import.meta.url))('playwright')
const shots = await mkdtemp(path.join(tmpdir(), 'codeva-chat-'))
console.log(shots)
process.env.VITE_API_URL='/api/v1'
const server = await createServer({ server: { host:'127.0.0.1', port:0 } })
let browser
try {
  await server.listen()
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:process.env.CODIC_BROWSER || (process.platform==='win32'?'msedge':undefined)})
  const page=await browser.newPage({viewport:{width:1360,height:850}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.addInitScript(()=>{
    localStorage.setItem('cookie-consent','{}')
    localStorage.setItem('user_name','Avery')
    localStorage.setItem('sb-access-token','demo-session')
  })
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin) return route.abort()
    if(url.pathname==='/src/lib/supabase.js') return route.fulfill({contentType:'application/javascript',body:`
      export const supabase={ auth:{
        getSession:async()=>({data:{session:{access_token:'demo-session',user:{id:'demo-user'}}}}),
        onAuthStateChange:()=>({data:{subscription:{}}}),
      }}
    `})
    if(url.pathname.endsWith('/agents') && route.request().resourceType()!=='document') return route.fulfill({json:{personas:[{id:'writing',division:'Studio',name:'Editor',description:'Check a draft.'}]}})
    if(url.pathname.startsWith('/api/')||url.pathname.includes('health')) return route.fulfill({json:{banned:false,threads:[{_id:'design',title:'Design a workspace'},{_id:'build',title:'Review a pull request'}],messages:[{role:'user',content:'Help me create a release plan.'},{role:'assistant',content:'Start with a short checklist.\n\n1. Review the changes.\n2. Run the tests.\n3. Publish the release.'}]}})
    return route.continue()
  })
  await page.goto(origin+'/chat',{waitUntil:'domcontentloaded', timeout:45000})
  const message=page.getByLabel('Message Codeva',{exact:true})
  await message.waitFor()
  for(const width of [1360,768,390,320]){
    await page.setViewportSize({width,height:850})
    await page.waitForTimeout(550)
    await page.screenshot({path:path.join(shots,width+'.png')})
    assert.ok(await page.locator('.cv-compose').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Composer overflows at '+width)
  }
  await page.getByRole('button',{name:'Learn',exact:true}).click()
  assert.match(await message.inputValue(),/Teach me/)
  await page.getByLabel('Choose an expert agent').click()
  await page.getByText('Editor',{exact:true}).click()
  await page.getByLabel('Agent: Editor').waitFor()
  await page.getByLabel('Open sidebar').click()
  await page.getByText('Design a workspace').click()
  await page.getByText('Help me create a release plan.').waitFor()
  await page.waitForTimeout(350)
  await page.screenshot({path:path.join(shots,'conversation.png')})
  await page.goto(origin+'/agents')
  await page.getByLabel('Search agents').fill('editor')
  await page.getByRole('link',{name:/Editor.*Start chat/}).click()
  await page.getByLabel('Agent: Editor').waitFor()
  await page.goto(origin+'/library')
  await page.getByLabel('Search library').fill('review')
  await page.getByRole('link',{name:/Review a pull request/}).click()
  await page.waitForURL('**/chat/build')
  assert.deepEqual(errors,[])
  console.log('Chat walkthrough passed')
} finally {
  await browser?.close()
  await server.close()
}
