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
  const settingsWrites=[]
  let deletionAttempts=0
  let settings={language:'en',appearance:'dark'}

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
        getSession:async()=>({data:{session:{access_token:'demo-session',user:{id:'demo-user',email:'avery@example.test',created_at:'2025-01-01',user_metadata:{name:'Avery'}}}}}),
        updateUser:async({data})=>data.name==='Unavailable'?{error:{message:'Please try again'}}:{data:{user:{id:'demo-user',email:'avery@example.test',user_metadata:data}}},
        onAuthStateChange:()=>({data:{subscription:{}}}),
      }}
    `})
    if(url.pathname==='/api/v1/settings'){
      if(route.request().method()==='PATCH') {
        const patch=route.request().postDataJSON()
        settingsWrites.push(patch)
        settings={...settings,...patch}
      }
      return route.fulfill({json:settings})
    }
    if(url.pathname.endsWith('/auth/delete-account')){
      deletionAttempts++
      return route.fulfill({status:500,json:{error:'Fixture failure'}})
    }
    if(url.pathname.endsWith('/api-keys') && route.request().resourceType()!=='document') return route.fulfill({json:[]})
    if(url.pathname.endsWith('/dossier')) return route.fulfill({status:404,json:{error:'No dossier'}})
    if(url.pathname.endsWith('/auth/me/stats')) return route.fulfill({json:{messagesSent:1234,threadsCreated:15,plan:'pro'}})
    if(url.pathname.endsWith('/usage/history')) return route.fulfill({json:{history:url.searchParams.get('days')==='7'?[]:[
      {date:new Date().toISOString().slice(0,10),model:'Studio',requests:6,measured:4,tokens_in:820,tokens_out:570}
    ]}})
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
  for (const section of ['profile','discover','usage']) {
    await page.goto(origin+'/'+section)
    await page.locator('.cv-'+section).waitFor()
    for (const width of [1360,390,320]) {
      await page.setViewportSize({width,height:900})
      await page.waitForTimeout(400)
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),section+' overflow at '+width)
      await page.screenshot({path:path.join(shots,section+'-'+width+'.png'),fullPage:true})
    }
    if (section==='profile') {
      await page.getByText('1,234',{exact:true}).waitFor()
      await page.getByRole('button',{name:'Edit display name'}).click()
      const input=page.getByLabel('Display name',{exact:true})
      await input.fill('Unavailable')
      await input.press('Enter')
      await page.getByText('Please try again',{exact:true}).waitFor()
      await input.fill('River')
      await input.press('Enter')
      await page.getByRole('heading',{name:'River'}).waitFor()
    } else if (section==='discover') {
      await page.getByLabel('Search prompts').fill('Zod')
      await page.getByRole('button',{name:'Preview Zod Validator Generator'}).click()
      await page.getByRole('link',{name:'Use in chat'}).click()
      await message.waitFor()
      await page.waitForFunction(()=>document.querySelector('textarea')?.value.includes('Generate a Zod'))
    } else {
      await page.getByText(/4 of 6 replies/).waitFor()
      await page.getByLabel('Chart metric').selectOption('Tokens')
      await page.getByRole('button',{name:'7 days',exact:true}).click()
      await page.getByText(/No saved replies/).waitFor()
    }
  }
  const failures=[]
  for (const route of ['settings','settings/account','settings/security','settings/personas','settings/connectors','settings/extensions','settings/invite','settings/billing','settings/api-keys','settings/usage','projects','projects/studio/demo','workflows','app/org','playground','voice','voice-chat','voice-settings','anonymous-chat','agents','library']) {
    await page.goto(origin+'/'+route,{waitUntil:'domcontentloaded'})
    for (const width of [1360,390]) {
      await page.setViewportSize({width,height:900})
      await page.waitForTimeout(width===1360 ? 1100 : 360)
      const state=await page.evaluate(()=>({
        path:location.pathname,overflow:document.documentElement.scrollWidth-innerWidth,
        text:document.body.innerText.trim().slice(0,60)
      }))
      if(route.startsWith('settings')) {
        if(width===390) await page.getByLabel('Settings section').waitFor()
        const overflow=await page.locator('.cv-settings-panel').evaluate(el=>el.scrollWidth-el.clientWidth)
        if(overflow>2) failures.push({route,width,overflow})
      }
      if(route==='settings/api-keys') await page.getByText('No active API keys found.').waitFor()
      console.log(route,width,state.text.replaceAll('\n',' '),state.overflow)
      if (state.path!=='/'+route || state.overflow>2 || !state.text || /something went wrong|system fault detected|runtime exception/i.test(state.text)) failures.push({route,width,state})
      await page.screenshot({path:path.join(shots,route.replaceAll('/','-')+'-'+width+'.png')})
    }
    if (route==='settings') {
      assert.deepEqual(settingsWrites,[{display_name:'River'}])
      await page.getByPlaceholder('Jane Smith',{exact:true}).waitFor()
      assert.equal(await page.getByPlaceholder('Jane Smith',{exact:true}).inputValue(),'River')
      await page.locator('select').filter({has:page.locator('option[value="HI"]')}).selectOption('HI')
      await page.getByText('Saved',{exact:true}).waitFor()
      assert.deepEqual(settingsWrites,[{display_name:'River'},{language:'hi'}])
      await page.getByLabel('Settings section').selectOption('account')
      await page.waitForURL('**/settings/account')
      page.once('dialog',async dialog=>{
        page.once('dialog',prompt=>prompt.accept('DELETE'))
        await dialog.accept()
      })
      await page.getByRole('button',{name:'Delete account',exact:true}).click()
      await page.getByText(/Could not confirm deletion/).waitFor()
      assert.equal(deletionAttempts,1)
    }
  }
  assert.deepEqual(failures,[])
  assert.deepEqual(errors,[])
  console.log('Chat walkthrough passed')
} finally {
  await browser?.close()
  await server.close()
}
