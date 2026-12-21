import assert from 'node:assert/strict'
import { test,mock,beforeEach } from 'node:test'
import { once } from 'node:events'
import express from 'express'
import request from 'supertest'
import { WebSocket,WebSocketServer } from 'ws'
import { encode,decode } from '@msgpack/msgpack'
import { installLiveVoice } from '../services/tts/live.js'
import { fishKeys } from '../services/tts/fish.js'

mock.module('../middleware/auth.js',{exports:{requireAuth(req,res,next){
  if (req.headers.authorization!=='Bearer sample') return res.sendStatus(401)
  req.user={id:'local'}
  next()
}}})
mock.module('../services/llm/keyPool.js',{exports:{getKey:()=>null}})
const app=express()
app.use(express.json())
app.use('/tts',(await import('./tts.routes.js')).default)
const origin='https://www.cybermindcli.info'
const post=path=>request(app).post('/tts/'+path).set('Authorization','Bearer sample').set('Origin',origin)
const body={voice_id:'gemini_female',text:'नमस्ते',provider:'fish'}
const pcm=()=>new Response(new Uint8Array([1,2,3,4]),{headers:{'Content-Type':'audio/pcm'}})
beforeEach(()=>{
  process.env.FISH_AUDIO_API_KEY_1='fake1'
  delete process.env.FISH_AUDIO_API_KEY_2
  delete process.env.FISH_AUDIO_API_KEY_3
  process.env.FISH_AUDIO_TTS_MODEL='s3-pro-free'
  process.env.GEMINI_VOICE_API_KEY='demo'
})
test('requires auth and validates agent, text, origin and provider',async()=>{
  for (const path of ['/tts/stream','/tts/live-ticket']) await request(app).post(path).send(body).expect(401)
  await request(app).post('/tts/live-ticket').set('Authorization','Bearer sample').expect(403)
  for(const invalid of [{voice_id:'other'},{text:' '},{text:'x'.repeat(4001)},{provider:'other'}]){
    await post('stream').send({...body,...invalid}).expect(400)
  }
  delete process.env.FISH_AUDIO_API_KEY_1
  await post('live-ticket').expect(503)
})
test('rotates unique Fish credentials, maps each agent to its own reference',async t=>{
  process.env.FISH_AUDIO_API_KEY_2='fake2'
  process.env.FISH_AUDIO_API_KEY_3='fake3'
  const keys=new Set()
  const labels=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.fish.audio/v1/tts')
    keys.add(options.headers.Authorization)
    const input=JSON.parse(options.body)
    labels.push(input.reference_id)
    assert.equal(input.sample_rate,24000)
    assert.equal(options.headers.model,'s3-pro-free')
    return pcm()
  })
  for (const [voice_id,label] of [['gemini_female','SARASWATI'],['gemini_female_2','LAKSHMI'],['gemini_male_1','MADHAV']]){
    process.env['FISH_AUDIO_VOICE_'+label]=label
    const r=await post('stream').send({...body,voice_id}).expect(200).expect('X-Voice-Provider','fish')
    assert.deepEqual([...r.body],[1,2,3,4])
  }
  assert.equal(keys.size,3)
  assert.deepEqual(labels,['SARASWATI','LAKSHMI','MADHAV'])
  process.env.FISH_AUDIO_API_KEY_3='fake2'
  assert.equal(fishKeys().length,2)
})
test('auth failure retries a different configured credential',async t=>{
  process.env.FISH_AUDIO_API_KEY_1='other1'
  process.env.FISH_AUDIO_API_KEY_2='other2'
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>++calls===1?new Response('rejected',{status:401}):pcm())
  await post('stream').send(body).expect(200).expect('X-Voice-Provider','fish')
  assert.equal(calls,2)
  assert.equal(fishKeys().length,1)
})
test('account quota switches to streamed Gemini without retrying the team',async t=>{
  process.env.FISH_AUDIO_API_KEY_2='fake2'
  let calls=0
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls++
    if (url.includes('fish.audio')) return new Response('private',{status:402})
    assert.equal(JSON.parse(options.body).generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Aoede')
    const evt='data: '+JSON.stringify({candidates:[{content:{parts:[{inlineData:{data:'AQIDBA==',mimeType:'audio/L16;rate=24000'}}]}}]})+'\r\n\r\n'
    return new Response(new ReadableStream({start(c){
      c.enqueue(Buffer.from(evt.slice(0,8)))
      c.enqueue(Buffer.from(evt.slice(8)))
      c.close()
    }}))
  })
  const result=await post('stream').send(body).expect(200).expect('X-Voice-Provider','gemini')
  assert.deepEqual([...result.body],[1,2,3,4])
  assert.equal(calls,2)
})
test('no provider details or text leak on failed audio',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('sensitive',{status:403}))
  const result=await post('stream').send({...body,provider:'gemini'}).expect(503)
  assert.doesNotMatch(result.text,/sensitive|नमस्ते/)
})
test('Murf routes all three agents to streaming PCM and never includes its key in the body',async t=>{
  process.env.MURF_API_KEY='murf-fixture'
  const voices=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://global.api.murf.ai/v1/speech/stream')
    assert.equal(options.headers['api-key'],'murf-fixture')
    assert.equal(options.redirect,'error')
    assert.doesNotMatch(options.body,/fixture/)
    const {voiceId,locale,format,sampleRate}=JSON.parse(options.body)
    assert.deepEqual([locale,format,sampleRate],['hi-IN','PCM',24000])
    voices.push(voiceId)
    return pcm()
  })
  for (const voice_id of ['gemini_female','gemini_female_2','gemini_male_1']) {
    await post('stream').send({...body,provider:'murf',voice_id}).expect(200).expect('X-Voice-Provider','murf')
  }
  assert.deepEqual(voices,['Pooja','Rachna','Pranav'])
})
test('socket enforces origin and one-time grants, ordered turns and mute',async()=>{
  process.env.FISH_AUDIO_API_KEY_1='socket-fixture'
  const server=app.listen(0,'127.0.0.1')
  const peer=new WebSocketServer({port:0,host:'127.0.0.1'})
  await once(peer,'listening')
  const sockets=installLiveVoice(server,()=>new WebSocket('ws://127.0.0.1:'+peer.address().port))
  const connect=async (ticket,site=origin)=>{
    const client=new WebSocket('ws://127.0.0.1:'+server.address().port+'/api/v1/tts/live',{origin:site})
    await once(client,'open')
    client.send(ticket)
    return client
  }
  try {
    const {ticket}=(await post('live-ticket').expect(200)).body
    const wrong=await connect(ticket,'https://unrelated.example')
    assert.equal((await once(wrong,'close'))[0],1008)
    const connection=once(peer,'connection')
    const client=await connect(ticket)
    const [upstream]=await connection
    assert.equal(decode((await once(upstream,'message'))[0]).type,'config')
    const read=async()=>JSON.parse((await once(client,'message'))[0])
    upstream.send(encode({type:'session_started'}))
    assert.equal((await read()).type,'ready')
    await post('live-ticket').expect(429)
    upstream.send(encode({type:'draft',turn_index:0,text:'pending'}))
    assert.equal((await read()).text,'pending')
    client.send('mute')
    client.send(Buffer.alloc(1280,7))
    const {data}=decode((await once(upstream,'message'))[0])
    assert.ok(data.every(v=>!v))
    client.send('unmute')
    client.send('speaking')
    assert.equal(decode((await once(upstream,'message'))[0]).speaking,true)
    upstream.send(encode({type:'committed',turn_index:0,text:'must be discarded'}))
    const msg={type:'committed',turn_index:1,user_turn:true,text:'first'}
    upstream.send(encode(msg))
    assert.equal((await read()).text,'first')
    upstream.send(encode(msg))
    upstream.send(encode({...msg,turn_index:2,user_turn:false}))
    assert.equal((await read()).text,'')
    client.send(Buffer.alloc(10))
    assert.equal((await once(client,'close'))[0],1008)
    const replay=await connect(ticket)
    assert.equal((await once(replay,'close'))[0],1008)
  } finally {
    for (const c of [...sockets.clients,...peer.clients]) c.terminate()
    peer.close()
    sockets.close()
    server.close()
  }
})

test('Madhav retains a gentle male speaker when Murf fails and Fish has no matching reference',async t=>{
  process.env.MURF_API_KEY='fixture'
  delete process.env.FISH_AUDIO_VOICE_MADHAV
  const hosts=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    hosts.push(new URL(url).hostname)
    const input=JSON.parse(options.body)
    if(url.includes('murf.ai')){
      assert.equal(input.voiceId,'Pranav')
      assert.equal(input.rate,-4)
      assert.equal(input.pitch,2)
      return new Response('busy',{status:503})
    }
    assert.equal(input.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,'Algieba')
    assert.match(input.contents[0].parts[0].text,/gentle male/)
    return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{inlineData:{data:'AQIDBA==',mimeType:'audio/L16;rate=24000'}}]}}]})+'\n\n')
  })
  await post('stream').send({...body,provider:'auto',voice_id:'gemini_male_1'}).expect(200).expect('X-Voice-Provider','codeva')
  assert.deepEqual(hosts,['global.api.murf.ai','generativelanguage.googleapis.com'])
})

test('only complete preset Narad prompts can use the speech cache',async t=>{
  process.env.MURF_API_KEY='sample'
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>{calls++;return pcm()})
  const greeting={voice_id:'gemini_male_1',text:'नमस्ते! मैं नारद हूँ। आज आप कैसे हैं?'}
  for(let i=0;i<2;i++){
    const response=await post('stream').send(greeting).expect(200).expect('X-Voice-Provider','codeva')
    assert.deepEqual([...response.body],[1,2,3,4])
  }
  assert.equal(calls,1)
  for(let i=0;i<2;i++)await post('stream').send({...greeting,text:'Private question'}).expect(200)
  await post('stream').send({...greeting,voice_id:'gemini_female'}).expect(200)
  await post('stream').send({...greeting,provider:'murf'}).expect(200)
  assert.equal(calls,5)
  delete process.env.MURF_API_KEY
})
