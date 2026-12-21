// Run with node --experimental-test-module-mocks scripts/verify-voice-call.mjs.
// Real React, Web Audio, Express and WebSocket bridge. No external accounts or microphone.
import { mock } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import path from 'node:path'
import express from 'express'
import { WebSocket, WebSocketServer } from 'ws'
import { decode,encode } from '@msgpack/msgpack'
import { installLiveVoice } from '../src/services/tts/live.js'

const root=fileURLToPath(new URL('../../frontend/',import.meta.url))
process.chdir(root)
const {createServer:createVite}=await import('../../frontend/node_modules/vite/dist/node/index.js')
const agents=['Saraswati','Lakshmi','Madhav']
for (const agent of agents) process.env['FISH_AUDIO_VOICE_'+agent.toUpperCase()]=agent
delete process.env.MURF_API_KEY
process.env.FISH_AUDIO_API_KEY_1='fixture'
delete process.env.FISH_AUDIO_API_KEY_2
delete process.env.FISH_AUDIO_API_KEY_3
mock.module('../src/middleware/auth.js',{exports:{requireAuth(req,res,next){
  if (req.headers.authorization!=='Bearer fixture') return res.sendStatus(401)
  req.user={id:'local'}
  next()
}}})
mock.module('../src/services/llm/keyPool.js',{exports:{getKey:()=>'fixture'}})
mock.module('@google/genai',{exports:{GoogleGenAI:class {
  models={generateContent:async input=>{
    const data=Buffer.from(input.contents[0].parts[0].inlineData.data,'base64')
    assert.equal(data.toString('ascii',0,4),'RIFF')
    assert.equal(data.readUInt32LE(24),16000)
    return {candidates:[{content:{parts:[{text:'Second turn'}]}}]}
  }}
}}})
const app=express()
const server=createServer(app)
const asr=new WebSocketServer({port:0,host:'127.0.0.1'})
await once(asr,'listening')
const live=installLiveVoice(server,()=>new WebSocket('ws://127.0.0.1:'+asr.address().port))
let delayTicket=false,finishTurn=null
const phrases=[]
let active, frames=0, persona='', played=[], sent=0, mistakes=[], lastHistory=[]
asr.on('connection',ws=>{
  active=ws
  ws.on('message',raw=>{
    const event=decode(raw)
    if (event.type==='config') {
      assert.equal(event.audio.sample_rate,16000)
      ws.send(encode({type:'session_started'}))
    }
    if (event.type==='audio') {
      assert.equal(event.data.byteLength,1280)
      frames++
    }
  })
})
const original=global.fetch
global.fetch=async (url,options)=>{
  if (String(url)!=='https://api.fish.audio/v1/tts') return original(url,options)
  const body=JSON.parse(options.body)
  assert.equal(body.format,'pcm')
  played.push(body.reference_id)
  phrases.push(body.text)
  return new Response(new ReadableStream({
    start(out){
      out.enqueue(new Uint8Array(24000))
      setTimeout(()=>{if (!options.signal.aborted) {out.enqueue(new Uint8Array(48000));out.close()}},240)
    },
  }),{headers:{'Content-Type':'audio/pcm'}})
}
app.use(express.json())
const {naradRoutes}=await import('../src/routes/narad.routes.js')
const {browserDriver}=await import('../src/services/naradWorker.mjs')
let sessions=0
app.use('/api/v1/narad/browser',naradRoutes(async()=>{
  let context
  const drive=await browserDriver({newContext:async opts=>(context=await browser.newContext(opts))})
  await context.route('https://example.org/**',route=>route.fulfill({
    contentType:'text/html',body:'<title>Live page</title><a href="/more" style="position:absolute;right:0">Next</a><button style="width:90vw;height:90vh" onclick="document.title=123">Press</button><p style="height:140vh">More</p>',
  }))
  sessions++
  return {drive,end(){sessions--;void context.close().catch(()=>{})}}
}))
const prefs={}
app.post('/api/v1/coder/web-search',(req,res)=>res.json({results:[
  {title:'First result',url:'https://example.org',snippet:'A public page about '+req.body.query},
  {title:'Hidden result',url:'javascript:void(0)',snippet:'Never display'},
]}))
app.get('/api/v1/settings',(_,res)=>res.json(prefs))
app.patch('/api/v1/settings',(req,res)=>{Object.assign(prefs,req.body);res.json(prefs)})
app.post('/api/v1/tts/live-ticket',(_,res,next)=>{
  if(!delayTicket)return next()
  setTimeout(()=>{if(!res.destroyed)next()},950)
})
app.use('/api/v1/tts',(await import('../src/routes/tts.routes.js')).default)
app.post('/api/v1/completions',(req,res)=>{
  assert.equal(req.body.purpose,'voice')
  assert.ok(req.body.messages.every(m=>['user','assistant'].includes(m.role)))
  persona={narad:'Naarad',gemini_female:'Saraswati',gemini_female_2:'Lakshmi',gemini_male_1:'Madhav'}[req.body.voiceId]
  lastHistory=req.body.messages.map(entry=>entry.content)
  sent++
  res.type('text/event-stream')
  const event='data: {"type":"token","content":"Welcome back!"}'
  if(lastHistory.at(-1)==='Tell me more'){
    const token=content=>'data: '+JSON.stringify({type:'token',content})+'\n\n'
    res.write(token('Let us start with a short walk outside and then we can plan '))
    finishTurn=()=>res.end(token('your evening.')+'data: [DONE]\n\n')
    return
  }
  // A proxy can leave the connection open after DONE or close without a final newline.
  if (sent===4) res.write(event+'\n\ndata: [DONE]\n\n')
  else if (sent===5) res.end(event)
  else res.end(event+'\n\ndata: [DONE]\n\n')
})
app.get(['/voice','/voice-chat','/narad'],(_,res)=>res.type('html').send(`<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<div id="root"></div><script type="module" src="/voice-fixture.js"></script>`))
const fixture=`
import React from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route} from 'react-router-dom'
import Studio from '/src/pages/app/VoicePage.jsx'
import Call from '/src/pages/app/VoiceChatPage.jsx'
import '/src/index.css'
createRoot(document.getElementById('root')).render(React.createElement(BrowserRouter,null,
  React.createElement(Routes,null,...[['/voice',Studio],['/voice-chat',Call],['/narad',Call]].map(([path,component])=>
    React.createElement(Route,{key:path,path,element:React.createElement(component)})))))
`
const vite=await createVite({
  root,configFile:false,envFile:false,appType:'custom',server:{middlewareMode:true,hmr:false},
  cacheDir:'node_modules/.vite-voice-test',
  esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom/client','react-router-dom','lucide-react','framer-motion']},
  plugins:[{name:'voice-fixture',enforce:'pre',resolveId(id){if(id==='/voice-fixture.js') return path.join(root,'voice-fixture.js')},load(id){
    if (id.endsWith('voice-fixture.js')) return fixture
    if (id.replaceAll('\\','/').endsWith('/src/lib/api.js')) return "export const API_BASE='/api/v1';export const getFreshToken=async()=>'fixture'"
  }}],
})
app.use(vite.middlewares)
server.listen(0,'127.0.0.1')
await once(server,'listening')
let browser
try {
  browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']})
  const page=await browser.newPage({viewport:{width:1360,height:900}})
  page.setDefaultTimeout(8500)
  page.on('console',msg=>{if(msg.type()==='error') console.log(msg.text().slice(0,150))})
  page.on('pageerror',err=>{mistakes.push(err.message);console.log(err.message.slice(0,160))})
  page.on('response',r=>{if (r.status()>=400) console.log('HTTP',r.status(),new URL(r.url()).pathname)})
  await page.route('https://**/*',route=>route.fulfill({status:200,contentType:'text/css',body:''}))
  await page.addInitScript(()=>{
    window.started=0
    window.stopped=0
    const stop=AudioBufferSourceNode.prototype.stop
    AudioBufferSourceNode.prototype.stop=function(...args){window.stopped++;return stop.apply(this,args)}
    // Feed deterministic speech and silence to the real microphone processor during fallback.
    const create=AudioContext.prototype.createMediaStreamSource
    AudioContext.prototype.createMediaStreamSource=function(stream){
      if (window.useTone===false) return create.call(this,stream)
      const oscillator=this.createOscillator()
      const gain=this.createGain()
      oscillator.connect(gain)
      gain.gain.value=0
      oscillator.start()
      window.say=()=>{
        const now=this.currentTime
        gain.gain.cancelScheduledValues(now)
        gain.gain.setValueAtTime(0.16,now)
        gain.gain.linearRampToValueAtTime(0.055,now+0.18)
        gain.gain.linearRampToValueAtTime(0.15,now+0.35)
        gain.gain.linearRampToValueAtTime(0,now+0.52)
      }
      return gain
    }
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){window.lastSpeed=this.playbackRate.value;window.firstPcm??=performance.now();window.started++;return start.apply(this,args)}
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  const shot=name=>process.env.VOICE_SHOTS && page.screenshot({path:path.join(process.env.VOICE_SHOTS,name+'.png'),fullPage:true})
  for (const agent of agents) {
    await page.goto('http://127.0.0.1:'+server.address().port+'/voice')
    await page.locator('.cv-voice-controls button').filter({hasText:agent}).click()
    if (agent==='Saraswati') await shot('voice-studio')
    await page.getByText('Open voice chat').click()
    if (agent==='Saraswati') await shot('voice-select')
    await button('Start voice session with '+agent).click()
    await page.getByText(/Live call · Speak/).waitFor()
    const previous=frames
    await page.waitForTimeout(360)
    assert.ok(frames>previous,'microphone frames')
    await page.evaluate(()=>window.say())
    await page.waitForTimeout(230)
    active.send(encode({type:'draft',turn_index:0,text:'नमस्ते'}))
    await page.getByText('नमस्ते',{exact:true}).waitFor()
    active.send(encode({type:'committed',turn_index:0,text:'नमस्ते',user_turn:true}))
    await page.waitForFunction(()=>window.started>0)
    assert.ok(persona.includes(agent))
    assert.equal(played.at(-1),agent)
    if (agent==='Saraswati') await shot('voice-call')
    await page.waitForTimeout(640)
    await page.evaluate(()=>window.say())
    active.send(encode({type:'user_turn_taken',turn_index:1}))
    await button('Interrupt reply').waitFor({state:'hidden'})
    assert.ok(await page.evaluate(()=>window.stopped>0))
    await button('Mute').click()
    active.send(encode({type:'committed',turn_index:1,text:'discard',user_turn:true}))
    await page.waitForTimeout(100)
    assert.equal(await page.getByText('discard').count(),0)
    await button('Unmute').click()
    await button('End session').click()
    await page.waitForTimeout(200)
    assert.equal(live.clients.size,0)
    assert.equal(asr.clients.size,0)
    console.log(agent,'passed')
  }
  assert.equal(sent,3)
  await page.setViewportSize({width:390,height:844})
  await shot('voice-mobile')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  await page.evaluate(()=>{window.useTone=true})
  await button('Start voice session with Madhav').click()
  await page.getByText(/Live call · Speak/).waitFor()
  await page.evaluate(()=>window.say())
  await page.waitForTimeout(230)
  active.send(encode({type:'committed',turn_index:0,text:'First turn',user_turn:true}))
  await page.getByText('Welcome back!',{exact:true}).waitFor()
  await page.waitForTimeout(610)
  active.close()
  await page.getByText(/Hands-free · Pause/).waitFor()
  await page.evaluate(()=>window.say())
  await page.getByText('Second turn',{exact:true}).waitFor()
  await page.getByText('Welcome back!',{exact:true}).nth(1).waitFor()
  assert.deepEqual(lastHistory,['First turn','Welcome back!','Second turn'])
  await page.getByText(/Live call · Speak/).waitFor({timeout:7000})
  await button('End session').click()
  console.log('Mid-call disconnect, hands-free Gemini transcription and history passed')
  await button('Send a message').click()
  const clip=Buffer.alloc(32044)
  clip.write('RIFF')
  clip.write('WAVE',8)
  clip.writeUInt32LE(16000,24)
  await page.locator('input[type=file]').setInputFiles({name:'sample.wav',mimeType:'audio/wav',buffer:clip})
  await page.getByText(/Text to playback/).waitFor()
  assert.deepEqual(lastHistory,['Second turn'])
  await page.getByLabel('Type a message').fill('Follow up')
  await button('Send').click()
  await page.getByText('Welcome back!',{exact:true}).nth(1).waitFor()
  assert.deepEqual(lastHistory,['Second turn','Welcome back!','Follow up'])
  await button('End session').click()
  console.log('Mobile voice note, spoken reply and text follow-up passed')
  await page.goto('http://127.0.0.1:'+server.address().port+'/voice-chat?mode=narad&callTest=1')
  await page.getByText('Meet Naarad').waitFor()
  await shot('narad-welcome')
  await button('Continue').click()
  await button('Continue without files').click()
  await page.getByLabel('Message Naarad').fill('Plan a short break')
  await button('Send message').click()
  await page.getByText('Welcome back!',{exact:true}).waitFor()
  assert.equal(persona,'Naarad')
  delayTicket=true
  const beforeCall=active
  await page.evaluate(()=>{window.useTone=true;window.firstPcm=null;window.lastSpeed=0})
  await button('Start call').evaluate(button=>button.addEventListener('click',()=>{window.tap=performance.now()},{once:true}))
  await button('Start call').click()
  await page.getByText(/मैं नारद हूँ|it’s Naarad/).waitFor()
  await page.waitForFunction(()=>window.lastSpeed>0 && window.lastSpeed<1)
  assert.equal(played.at(-1),'Madhav')
  const elapsedMs=await page.evaluate(()=>Math.round(window.firstPcm-window.tap))
  console.log('Naarad click to first scheduled PCM (simulated TTS, 950ms ticket delay):',elapsedMs,'ms')
  assert.ok(elapsedMs<950 && active===beforeCall)
  await page.getByText(/Greeting \d+ ms/).waitFor()
  await page.getByText(/Mic connected/).waitFor()
  delayTicket=false
  const stopped=await page.evaluate(()=>{window.say();return window.stopped})
  await page.waitForFunction(n=>window.stopped>n,stopped,{timeout:1200})
  await page.getByText(/Stop \d+ ms/).waitFor()
  await page.locator('.nr-call').getByText(/Listening/).waitFor()
  const phraseStart=phrases.length
  const scheduled=await page.evaluate(()=>window.started)
  active.send(encode({type:'committed',turn_index:0,text:'Tell me more',user_turn:true}))
  await page.getByText('Tell me more',{exact:true}).waitFor()
  await page.waitForFunction(n=>window.started>n,scheduled,{timeout:2500})
  assert.ok(phrases[phraseStart].startsWith('Let us start'))
  await page.getByText(/Reply \d+ ms/).waitFor()
  finishTurn()
  await page.getByText(/we can plan your evening/).waitFor()
  await page.getByText(/मैं सुन रहा हूँ|Take your time/).waitFor({timeout:21000})
  assert.equal(phrases.slice(phraseStart,phraseStart+2).join(' '),'Let us start with a short walk outside and then we can plan your evening.')
  await button('Mute').click()
  await button('Unmute').click()
  await shot('narad-mobile-call')
  await button('End call').click()
  await button('Reminders and preferences').click()
  await page.getByLabel('Companion name').fill('Guide')
  await button('Rename').click()
  await button('Close preferences').click()
  await button('Guide').waitFor()
  assert.equal(prefs.narad_name,'Guide')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
  console.log('Naarad setup, chat, call, mute, end and rename passed')
  await page.getByText(/Call ended/).waitFor()
  await button('Naarad menu').click()
  await button('Pause').click()
  assert.equal(await page.getByLabel('Message Naarad').isDisabled(),true)
  await button('Resume conversation').click()
  await button('Open Naarad browser').click()
  await button('Connect browser').waitFor()
  assert.equal(sessions,0)
  await page.waitForTimeout(320)
  await shot('narad-connect')
  await button('Connect browser').click()
  await page.getByLabel('Search or enter an address').fill('javascript:alert(1)')
  await button('Go').click()
  await page.getByText('Enter a public HTTPS address.').waitFor()
  await button('Close browser').click()
  await page.setViewportSize({width:1440,height:900})
  await page.getByLabel('Message Naarad').fill('Search for lotus')
  await button('Send message').click()
  await button('Connect browser').click()
  await button('First result').waitFor()
  assert.equal(await page.getByText('Hidden result').count(),0)
  await button('Attach to chat').click()
  await page.getByText(/Review attached excerpt/).waitFor()
  await button('Take over').click()
  await page.getByLabel('Message Naarad').fill('Open result one')
  await page.getByText(/Review attached excerpt/).click()
  await button('Remove').click()
  await button('Send message').click()
  await page.getByText(/Browser control is yours/).waitFor()
  assert.equal(await page.locator('iframe').count(),0)
  await button('Let Naarad browse').click()
  await page.route('https://example.org/**',route=>route.fulfill({contentType:'text/html',body:'Example'}))
  await page.getByLabel('Message Naarad').fill('रिजल्ट एक खोलो')
  await button('Send message').click()
  await page.getByAltText('Live page').waitFor()
  assert.equal(sessions,1)
  await shot('narad-page')
  await page.getByLabel('Message Naarad').fill('नारद अपने ब्राउज़र में मेरे लिए example.org खोल दो')
  await button('Send message').click()
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('input')).some(input=>
    input.getClientRects().length && input.value==='https://example.org/'),null,{timeout:4000})
  await page.getByLabel('Message Naarad').fill('Open link Next')
  await button('Send message').click()
  await page.getByText('Opened the link.',{exact:true}).waitFor()
  assert.ok((await page.getByLabel('Search or enter an address').last().inputValue()).endsWith('/more'))
  await page.getByLabel('Message Naarad').fill('Scroll down')
  await button('Send message').click()
  await page.getByText('Done.',{exact:true}).waitFor()
  await button('Take over').click()
  await button('Let Naarad browse').waitFor()
  await page.getByAltText('Live page').filter({visible:true}).click({position:{x:50,y:25}})
  await page.getByAltText('123').waitFor()
  await button('New browser tab').click()
  await shot('narad-split')
  await button('Close browser').click()
  await button('Naarad menu').click()
  assert.equal(sessions,0)
  await button('Advanced').click()
  await button('Restart session').click()
  assert.equal(await page.getByText(/Call ended/).count(),0)
  await page.goto('http://127.0.0.1:'+server.address().port+'/narad')
  await page.getByLabel('Message Naarad').waitFor()
  console.log('Naarad browser, search, attachment, pause, restart and dedicated route passed')
  assert.deepEqual(mistakes,[])
} finally {
  await browser?.close()
  await vite.close()
  for (const client of [...live.clients,...asr.clients]) client.terminate()
  live.close()
  asr.close()
  server.closeAllConnections()
  server.close()
}
