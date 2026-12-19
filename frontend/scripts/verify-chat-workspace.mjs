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
  const collections={projects:[],workflows:[]}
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
    const match=url.pathname.match(/^\/api\/v1\/(projects|workflows)(?:\/([^/]+))?$/)
    if(match){
      const [,kind,id]=match
      const records=collections[kind]
      const method=route.request().method()
      if(method==='GET' && !id) return route.fulfill({json:kind==='projects'?records:{workflows:records}})
      const item=id?records.find(x=>x._id===id):{_id:'demo'}
      if(!item) return route.fulfill({status:404,json:{error:'Not found'}})
      if(method==='DELETE') records.splice(records.indexOf(item),1)
      if(method==='POST'||method==='PUT') Object.assign(item,route.request().postDataJSON())
      if(!id) records.push(item)
      return route.fulfill({json:kind==='projects'?item:{workflow:item}})
    }
    if(url.pathname==='/api/v1/models') return route.fulfill({json:{models:[
      {id:'crowllm/configured/particle-1:free',provider:'CrowLLM',model:'particle-1:free',tier:'free'}
    ]}})
    if(url.pathname==='/api/v1/agent/models') return route.fulfill({json:{models:[
      {id:'auto',name:'Auto'},{id:'codeva/arjun',name:'Arjun'},{id:'locked',name:'Premium',locked:true}
    ]}})
    if(url.pathname==='/api/v1/agent/complete'){
      const {model,messages,temperature,system}=route.request().postDataJSON()
      if(messages[0].content==='test limit') return route.fulfill({status:429,json:{error:'Slow down'}})
      if(messages[0].content==='test stop') await new Promise(resolve=>setTimeout(resolve,1500))
      return route.fulfill({json:{model,usage:{total_tokens:23},choices:[{message:{content:system+' '+messages[0].content+' '+temperature}}]}})
    }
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
    const team={_id:'studio',name:'Studio North',status:'active',plan:'team',seats_standard:5,seats_premium:2}
    if(url.pathname.endsWith('/orgs')) return route.fulfill({json:{organizations:[team],invitations:[]}})
    if(url.pathname.endsWith('/orgs/studio')) return route.fulfill({json:{
      organization:team,my_role:'owner',membership_id:'owner',seats:{standard:1,premium:0},
      members:[{id:'owner',full_name:'Avery',email:'avery@example.test',role:'owner',seat_type:'standard',status:'active'}]
    }})
    if(url.pathname.endsWith('/usage/history')) return route.fulfill({json:{history:url.searchParams.get('days')==='7'?[]:[
      {date:new Date().toISOString().slice(0,10),model:'Studio',requests:6,measured:4,tokens_in:820,tokens_out:570}
    ]}})
    if(url.pathname.endsWith('/agents') && route.request().resourceType()!=='document') return route.fulfill({json:{personas:[{id:'writing',division:'Studio',name:'Editor',description:'Check a draft.'}]}})
    if(url.pathname.startsWith('/api/')||url.pathname.includes('health')) return route.fulfill({json:{banned:false,threads:[{_id:'design',title:'Design a workspace'},{_id:'build',title:'Review a pull request'}],messages:[{role:'user',content:'Help me create a release plan.'},{role:'assistant',content:'Start with a short checklist.\n\n1. Review the changes.\n2. Run the tests.\n3. Publish the release.'}]}})
    return route.continue()
  })
  async function verifyPlayground(){
  await page.goto(origin+'/playground')
  const picker=page.getByRole('combobox',{name:'Model'})
  await picker.selectOption('codeva/arjun')
  assert.equal(await picker.locator('option[value="locked"]').isDisabled(),true)
  await page.getByLabel('System prompt').fill('Summarize')
  const prompt=page.getByLabel('User prompt')
  const run=page.getByRole('button',{name:'Run prompt'})
  await prompt.fill('test limit')
  await run.click()
  await page.getByText(/Request limit reached/).waitFor()
  await prompt.fill('test stop')
  await run.click()
  await page.getByRole('button',{name:'Stop',exact:true}).click()
  await page.getByText(/Stopped waiting/).waitFor()
  await prompt.fill('Release notes')
  await run.click()
  await page.getByText('Summarize Release notes 0.4',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Show JSON'}).click()
  await page.getByText(/total_tokens/).waitFor()
  for(const width of [1360,390,320]){
    await page.setViewportSize({width,height:900})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    if(width < 800) {
      const history = page.locator('.pg-studio aside')
      assert.equal(await history.isVisible(),false)
      await page.getByRole('button',{name:'Run history'}).click()
      await history.waitFor({state:'visible'})
      await page.getByRole('button',{name:'Close history'}).click()
      await history.waitFor({state:'hidden'})
    }
    await page.screenshot({path:path.join(shots,'playground-result-'+width+'.png'),fullPage:true})
  }
  await page.setViewportSize({width:1360,height:850})
  assert.deepEqual(errors,[])
  console.log('Playground passed')
  }
  if(!process.argv.includes('--voice')) await verifyPlayground()
  if(!process.argv.includes('--playground') && !process.argv.includes('--voice')) await verifyWorkspace()
  if(!process.argv.includes('--playground')) await verifyVoice()
  async function verifyVoice(){
    await page.addInitScript(()=>{
      window.audioStats={released:0,started:0,ended:0}
      Object.defineProperty(navigator,'mediaDevices',{value:{
        async getUserMedia(){return {getTracks:()=>[{stop(){window.audioStats.released++}}]}}
      }})
      window.Audio=class {
        play(){ setTimeout(()=>this.onended(),25);return Promise.resolve() }
        pause(){}
      }
      window.SpeechRecognition=class {
        start(){ window.audioStats.started++;window.recognizer=this;this.onstart() }
        stop(){ window.audioStats.ended++;this.onend() }
      }
    })
    const requests=[]
    await page.route('**/api/v1/completions',route=>route.fulfill({
      contentType:'text/event-stream',body:'data: {"type":"token","content":"Welcome back."}\n\ndata: [DONE]\n\n'
    }))
    await page.route('**/api/v1/tts',async route=>{
      requests.push(route.request().postDataJSON())
      await new Promise(resolve=>setTimeout(resolve,1000))
      await route.fulfill({status:200,body:''}).catch(()=>{})
    })
    for(const width of [1360,390]){
      await page.setViewportSize({width,height:900})
      await page.goto(origin+'/voice')
      await page.getByRole('button',{name:/Lakshmi/}).click()
      await page.getByRole('slider').press('Home')
      await page.screenshot({path:path.join(shots,'studio-'+width+'.png'),fullPage:true})
      await page.getByRole('button',{name:'Preview voice'}).click()
      await page.getByRole('button',{name:'Stop preview'}).click()
      await page.getByText('Voice settings',{exact:true}).click()
      await page.getByLabel('Reading voice').waitFor()
      assert.equal(await page.getByLabel('Reading voice').inputValue(),'gemini_female_2')
      await page.screenshot({path:path.join(shots,'voice-settings-'+width+'.png'),fullPage:true})
      await page.getByRole('link',{name:'Open voice chat'}).click()
      await page.getByRole('button',{name:'Start voice session with Lakshmi'}).click()
      await page.getByText('Listening…',{exact:true}).first().waitFor()
      await page.evaluate(()=>{
        const result=Object.assign([{transcript:'Test greeting'}],{isFinal:true})
        window.recognizer.onresult({resultIndex:0,results:[result]})
      })
      await page.waitForFunction(()=>window.audioStats.started===2)
      await page.getByRole('button',{name:/End Session/i}).click()
      await page.waitForTimeout(650)
      assert.deepEqual(await page.evaluate(()=>window.audioStats),{released:1,started:2,ended:2})
    }
    assert.equal(requests.length,4)
    assert.equal(requests[1].text,"Welcome back.")
    for(const req of requests) assert.deepEqual([req.voice_id,req.speed],['gemini_female_2',0.5])
    assert.deepEqual(errors,[])
    console.log('Voice studio passed')
  }
  async function verifyWorkspace(){
  await page.goto(origin+'/chat',{waitUntil:'domcontentloaded', timeout:45000})
  const message=page.getByLabel('Message Codeva',{exact:true})
  await message.waitFor()
  settings.save_history=false
  await page.reload()
  await message.waitFor()
  await page.getByText(/New messages stay out of your chat history/).waitFor()
  let savedThread=false
  const watch=req=>{if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/v1/chat')savedThread=true}
  page.on('request',watch)
  await page.route('**/api/v1/completions',route=>route.fulfill({contentType:'text/event-stream',body:'data: {"type":"token","content":"Private answer"}\n\ndata: {"type":"done"}\n\n'}),{times:1})
  await message.fill('Private prompt')
  await message.press('Enter')
  await page.getByText('Private answer',{exact:true}).first().waitFor()
  assert.equal(savedThread,false)
  page.off('request',watch)
  settings.save_history=true
  await page.reload()
  await message.waitFor()
  await page.getByText(/New messages stay out of your chat history/).waitFor({state:'hidden'})
  await page.getByTitle('Start Voice Chat',{exact:true}).first().click()
  await page.waitForURL('**/voice-chat')
  await page.getByRole('button',{name:/^Start voice session with /}).waitFor()
  await page.goBack()
  await message.waitFor()
  await page.getByLabel('Choose model, Abhimanyu').click()
  await page.getByText('More models',{exact:true}).click()
  await page.getByLabel('Find a model or provider').fill('crowllm')
  await page.getByText('particle-1:free',{exact:true}).click()
  await page.getByLabel('Choose model, particle-1:free').waitFor()
  const replies=[{label:'Writer',content:'A clear answer',elapsed:10},{label:'Reader',content:'It works',elapsed:7}]
  const transcript=[{role:'user',content:'Compare'},{role:'assistant',content:'The summary',councilResponses:replies}]
  await page.route('**/api/v1/chat',route=>route.request().method()==='POST'
    ?route.fulfill({json:{_id:'reply',title:'Comparison',model_id:'council'}}):route.fallback())
  let model
  await page.route('**/api/v1/chat/reply/messages',route=>{
    if(route.request().method()==='GET') return route.fulfill({json:{messages:transcript}})
    model=route.request().postDataJSON().model
    const chunks=[{type:'council_responses',content:JSON.stringify(replies)},{type:'token',content:'The summary'},{type:'done'}]
    return route.fulfill({contentType:'text/event-stream',body:chunks.map(c=>'data: '+JSON.stringify(c)+'\n\n').join('')})
  })
  await page.goto(origin+'/chat?mode=council')
  await page.getByLabel('Choose model, Council').waitFor()
  await page.getByRole('button',{name:'Chats',exact:true}).click()
  await page.getByRole('button',{name:'Learn',exact:true}).waitFor()
  await page.getByRole('button',{name:'Council Mode',exact:true}).click()
  await page.getByLabel('Choose model, Council').waitFor()
  await page.getByRole('button',{name:'Compare',exact:true}).click()
  await page.screenshot({path:path.join(shots,'council.png')})
  await message.press('Enter')
  await page.getByText('The summary').waitFor()
  assert.equal(model,'council')
  await page.reload()
  await page.getByLabel('Choose model, Council').waitFor()
  await page.getByRole('button',{name:/Council Responses/}).click()
  await page.getByText('Writer',{exact:true}).click()
  await page.getByText('A clear answer').waitFor()
  await page.screenshot({path:path.join(shots,'reply.png')})
  await page.getByRole('button',{name:'New chat',exact:true}).click()
  await page.unroute('**/api/v1/chat')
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
  for(const kind of ['projects','workflows']){
    const label=kind.slice(0,-1)
    const project=label==='project'
    if (kind==='projects') {
      await page.goto(origin+'/chat')
      await page.getByLabel('Open sidebar').click()
      await page.getByRole('button',{name:'Projects',exact:true}).click()
    } else await page.goto(origin+'/'+kind)
    await page.getByRole('button',{name:'New '+label}).click()
    const dialog=page.getByRole('dialog')
    await dialog.getByLabel('Name',{exact:true}).fill('Release notes')
    await dialog.getByLabel(project?'Project instructions':'Prompt template').fill('Write a summary of this release.')
    await dialog.getByLabel('Starting model').selectOption({label:'Arjun'})
    await dialog.getByRole('button',{name:'Create '+label}).click()
    await page.getByLabel('Edit Release notes').click()
    await dialog.getByLabel('Description').fill('Product updates')
    await dialog.getByRole('button',{name:'Save changes'}).click()
    await page.getByText('Product updates').waitFor()
    for (const width of [1360,390]) {
      await page.setViewportSize({width,height:900})
      await page.screenshot({path:path.join(shots,kind+'-filled-'+width+'.png')})
    }
    await page.getByLabel('Search '+kind).fill('missing')
    await page.getByRole('button',{name:'Clear search'}).click()
    await page.getByRole('link',{name:project?'Start chat':'Open draft'}).click()
    await page.getByText(/ · Release notes/).waitFor()
    await page.getByLabel('Choose model, Arjun').waitFor()
    await message.waitFor()
    assert.equal(await message.inputValue(),project?'':'Write a summary of this release.')
    assert.ok(!page.url().includes('prompt='))
    await page.goto(origin+'/'+kind)
    await page.getByLabel('Delete Release notes').click()
    await dialog.getByRole('button',{name:'Delete',exact:true}).click()
    await page.getByText('Create your first '+label).waitFor()
  }
  const failures=[]
  for (const route of ['settings','settings/account','settings/security','settings/personas','settings/connectors','settings/extensions','settings/invite','settings/billing','settings/api-keys','settings/usage','projects','projects/studio/demo','workflows','workspace','app/org','playground','voice','voice-chat','voice-settings','agents','library']) {
    await page.goto(origin+'/'+route,{waitUntil:'domcontentloaded'})
    for (const width of [1360,390]) {
      await page.setViewportSize({width,height:900})
      await page.waitForTimeout(width===1360 ? 1100 : 360)
      const state=await page.evaluate(()=>({
        path:location.pathname,overflow:document.documentElement.scrollWidth-innerWidth,
        text:document.body.innerText.trim().slice(0,60)
      }))
      if(route==='workspace'){
        await page.getByRole('heading',{name:'Your workspace'}).waitFor()
        await page.locator('.workspace-history a').first().waitFor()
      }
      if(route==='app/org'){
        await page.getByRole('heading',{name:'Studio North'}).waitFor()
        await page.getByRole('button',{name:'Invite member'}).waitFor()
      }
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
  }
} finally {
  await browser?.close()
  await server.close()
}
