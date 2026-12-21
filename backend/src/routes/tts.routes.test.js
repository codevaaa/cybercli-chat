import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'

const calls = []
let serverKey
let response
let userId = 0

mock.module('../middleware/auth.js', { exports: {
  optionalAuth: (_req, _res, next) => next(),
  requireAuth: (req, res, next) => {
    if (req.headers.authorization !== 'Bearer demo') return res.status(401).json({ error: 'Unauthorized' })
    req.user = { id: String(userId) }
    next()
  },
} })
mock.module('../services/llm/keyPool.js', { exports: {
  getKey: provider => provider === 'gemini' ? serverKey : null,
} })
mock.module('@google/genai', { exports: {
  GoogleGenAI: class {
    constructor(options) {
      this.models = {
        async generateContent(input) {
          calls.push({ options, input })
          if (response instanceof Error) throw response
          return response
        },
      }
    }
  },
} })

const app = express()
app.use(express.json({ limit: '10mb' }))
app.use('/api/v1/tts', (await import('./tts.routes.js')).default)
const transcribe = () => request(app).post('/api/v1/tts/stt').set('Authorization', 'Bearer demo')
const speak = () => request(app).post('/api/v1/tts').set('Authorization', 'Bearer demo')

function wav(size = 46) {
  const audio = Buffer.alloc(size)
  audio.write('RIFF')
  audio.writeUInt32LE(size - 8, 4)
  audio.write('WAVEfmt ', 8)
  audio.writeUInt32LE(16, 16)
  audio.writeUInt16LE(1, 20)
  audio.writeUInt16LE(1, 22)
  audio.writeUInt32LE(16000, 24)
  audio.writeUInt32LE(32000, 28)
  audio.writeUInt16LE(2, 32)
  audio.writeUInt16LE(16, 34)
  audio.write('data', 36)
  audio.writeUInt32LE(size - 44, 40)
  return { audio_base64: audio.toString('base64'), mime_type: 'audio/wav' }
}

beforeEach(() => {
  userId++
  delete process.env.GROQ_VOICE_API_KEY
  delete process.env.GROQ_STT_MODEL
  delete process.env.GEMINI_VOICE_API_KEY
  delete process.env.GEMINI_STT_MODEL
  delete process.env.GEMINI_TTS_MODEL
  calls.length = 0
  serverKey = 'fixture'
  response = { candidates: [{ content: { parts: [{ text: '  नमस्ते दुनिया\n' }] } }] }
})

test('Whisper requires sign-in and a dedicated key and rejects unsupported input', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected upstream call') })
  const config = () => request(app).get('/api/v1/tts/stt/groq')
  await config().expect(401)
  await config().set('Authorization', 'Bearer demo').expect(200, { configured: false })
  const input = { ...wav(), provider: 'groq' }
  await transcribe().set('X-Groq-API-Key', 'client').send(input).expect(503)
  process.env.GROQ_VOICE_API_KEY = 'fixture'
  await config().set('Authorization', 'Bearer demo').expect('Cache-Control', 'private, no-store').expect(200, { configured: true })
  await transcribe().send({ ...input, mime_type: 'audio/aac' }).expect(400)
  await transcribe().send({ ...input, provider: [] }).expect(400)
  process.env.GROQ_STT_MODEL = 'other'
  await transcribe().send(input).expect(503)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(calls.length, 0)
})

test('Whisper receives the original multipart file with server-selected credentials and model', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: ' नमस्ते ', other: 'detail' }))
  process.env.GROQ_VOICE_API_KEY = 'fixture'
  const input = { ...wav(), provider: 'groq' }
  for (const model of ['whisper-large-v3-turbo', 'whisper-large-v3']) {
    if (model === 'whisper-large-v3') process.env.GROQ_STT_MODEL = model
    await transcribe().send(input).expect('Cache-Control', 'private, no-store').expect(200, { text: 'नमस्ते', language: 'auto' })
    const [url, options] = fetch.mock.calls.at(-1).arguments
    assert.equal(url, 'https://api.groq.com/openai/v1/audio/transcriptions')
    assert.equal(options.headers.Authorization, 'Bearer fixture')
    assert.equal(options.body.get('model'), model)
    const file = options.body.get('file')
    assert.equal(file.name, 'speech.wav')
    assert.equal(file.type, 'audio/wav')
    assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), input.audio_base64)
  }
  assert.equal(calls.length, 0)
})

test('Whisper errors stay private and never forward a clip to another service', async t => {
  process.env.GROQ_VOICE_API_KEY = 'fixture'
  let status
  t.mock.method(globalThis, 'fetch', async () => {
    if (!status) throw new Error('private failure')
    return Response.json({ message: 'private' }, { status })
  })
  for (status of [401, 429, 500, 200, 0]) {
    const result = await transcribe().send({ ...wav(), provider: 'groq' })
      .expect(status === 429 ? 429 : status === 401 ? 503 : 502)
    assert.doesNotMatch(result.text, /private|fixture/)
  }
  assert.equal(calls.length, 0)
})

test('Whisper limits clip bursts per account without blocking Gemini', async t => {
  process.env.GROQ_VOICE_API_KEY = 'fixture'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: 'ok' }))
  const input = { ...wav(), provider: 'groq' }
  for (let i = 0; i < 10; i++) await transcribe().send(input).expect(200)
  await transcribe().send(input).expect(429).expect('Retry-After', '60')
  assert.equal(fetch.mock.callCount(), 10)
  await transcribe().send(wav()).expect(200)
  userId++
  await transcribe().send(input).expect(200)
})

test('speech output still serves WAV and signals browser fallback when unconfigured', async () => {
  await request(app).post('/api/v1/tts').send({ text: 'hello' }).expect(401)
  await speak().send({ text: 'a'.repeat(4001) }).expect(413)
  response = { candidates: [{ content: { parts: [{ inlineData: { data: 'AAAAAA==' } }] } }] }
  await speak().send({ text: ' ' }).expect(400)
  await speak().send({ text: {} }).expect(400)
  await speak().send({ text: 'hello', speed: {} }).expect(400)
  await speak().send({ text: 'hello', voice_id: false }).expect(400)
  const spoken = await speak().send({ text: 'hello', speed: 1.25 }).expect('Content-Type', 'audio/wav')
    .expect('Cache-Control', 'private, no-store').expect(200)
  assert.equal(Number(spoken.headers['content-length']), 48)
  assert.equal(calls[0].input.config.speechConfig.speakingRate, undefined)
  assert.equal(calls[0].input.model, 'gemini-3.1-flash-tts-preview')
  assert.equal(calls[0].options.httpOptions.apiVersion, 'v1beta')
  serverKey = null
  const result = await speak().send({ text: 'hello' }).expect(503)
  assert.equal(result.body.fallback, 'browser')
})

test('speech synthesis masks upstream errors and retains the browser fallback', async () => {
  for (const status of [403, 500]) {
    response = Object.assign(new Error('upstream private detail'), { status })
    const result = await speak().send({ text: 'hello' }).expect(status === 403 ? 503 : 502)
    assert.equal(result.body.fallback, 'browser')
    assert.doesNotMatch(result.text, /upstream private detail/)
  }
})

test('speech input requires sign-in and a server-side Gemini key', async () => {
  await request(app).post('/api/v1/tts/stt').send(wav()).expect(401)
  serverKey = null
  await transcribe().set('X-Gemini-API-Key', 'client').send(wav()).expect(503)
  assert.equal(calls.length, 0)
})

test('speech input sends the original WAV to Gemini and returns trimmed Unicode text privately', async () => {
  const recording = wav()
  await transcribe().send(recording).expect('Cache-Control', 'private, no-store')
    .expect(200, { text: 'नमस्ते दुनिया', language: 'auto' })
  assert.equal(calls.length, 1)
  const [{ options, input }] = calls
  assert.deepEqual(options, { apiKey: serverKey, httpOptions: { apiVersion: 'v1beta', timeout: 25000 } })
  assert.equal(input.model, 'gemini-3.1-flash-lite')
  assert.deepEqual(input.contents[0].parts[0].inlineData, { mimeType: 'audio/wav', data: recording.audio_base64 })
  assert.match(input.contents[0].parts[1].text, /transcribe/i)
})

test('speech input uses WebM by default and accepts an empty transcript for silence', async () => {
  response = { candidates: [] }
  await transcribe().send({ audio_base64: 'GkXfow==' }).expect(200, { text: '', language: 'auto' })
  assert.equal(calls[0].input.contents[0].parts[0].inlineData.mimeType, 'audio/webm')
})

test('speech input rejects malformed recordings before calling Gemini', async () => {
  const valid = wav()
  for (const recording of [
    {}, { audio_base64: 42 }, { audio_base64: '' }, { audio_base64: '!!' },
    { audio_base64: 'YQ' }, { audio_base64: 'YQ==\n' },
    { ...valid, mime_type: 'image/png' }, wav(44),
    { ...valid, audio_base64: Buffer.alloc(46).toString('base64') },
    { ...valid, audio_base64: Buffer.from('RIFF' + 'x'.repeat(42)).toString('base64') },
    { ...valid, audio_base64: Buffer.from('ÒIFFxxxxWAVE' + 'x'.repeat(34), 'latin1').toString('base64') },
  ]) await transcribe().send(recording).expect(400)
  assert.equal(calls.length, 0)
})

test('speech input allows exactly 6 MiB decoded and rejects one additional byte', async () => {
  const maxBytes = 6 * 1024 * 1024
  await transcribe().send(wav(maxBytes)).expect(200)
  await transcribe().send(wav(maxBytes + 1)).expect(400)
  assert.equal(calls.length, 1)
})

test('speech input failures never expose the recording or upstream error detail', async () => {
  response = new Error('private diagnostic and provider token')
  await transcribe().send(wav()).expect('Cache-Control', 'private, no-store')
    .expect(502, { error: 'Speech transcription is temporarily unavailable.', fallback: 'browser' })
})

test('both endpoints respect dedicated credentials and model IDs and never trust a browser key', async () => {
  process.env.GEMINI_VOICE_API_KEY = 'dedicated'
  process.env.GEMINI_TTS_MODEL = 'custom-speech'
  process.env.GEMINI_STT_MODEL = 'custom-transcription'
  response.candidates[0].content.parts.unshift({ thought: true, text: 'hidden' })
  await transcribe().send({ mime_type: 'audio/mp4', audio_base64: 'YQ==' }).expect(200, { text: 'नमस्ते दुनिया', language: 'auto' })
  assert.equal(calls[0].input.contents[0].parts[0].inlineData.mimeType, 'audio/m4a')
  response = { candidates: [{ content: { parts: [{ inlineData: { data: wav().audio_base64, mimeType: 'audio/wav' } }] } }] }
  await speak().set('X-Gemini-API-Key', 'dummy').send({ text: 'ok' }).expect(200).expect('Content-Length', '46')
  assert.deepEqual(calls.map(c => [c.input.model, c.options.apiKey]), [
    ['custom-transcription', 'dedicated'], ['custom-speech', 'dedicated'],
  ])
})

test('quota errors are private and advertise a browser fallback with a retry delay', async () => {
  response = Object.assign(new Error('private detail'), {status: 429})
  for (const call of [speak().send({ text: 'ok' }), transcribe().send(wav())]) {
    const result = await call.expect(429).expect('Retry-After', '60')
    assert.equal(result.body.fallback, 'browser')
    assert.doesNotMatch(result.text, /private detail/)
  }
})

test('handles the installed SDK string-only quota and credential errors', async () => {
  response = new Error('got status: 429 Too Many Requests. private data')
  const result = await transcribe().send(wav()).expect(429).expect('Retry-After', '60')
  assert.doesNotMatch(result.text, /private data/)
  response = new Error('got status: 403 Forbidden. private data')
  await speak().send({ text: 'hello' }).expect(503)
})

test('invalid provider audio falls back without returning an empty WAV', async () => {
  await speak().send({ text: 'test' }).expect(502)
  response = { candidates: [{ content: { parts: [{ inlineData: { data: 'YQ==' } }] } }] }
  await speak().send({ text: 'test' }).expect(502)
})

test('long notes detect available engines and fail over without exposing provider names',async t=>{
  const status=()=>request(app).get('/api/v1/tts/stt/status')
  await status().expect(401)
  serverKey=null
  await status().set('Authorization','Bearer demo').expect(200,{configured:false})
  process.env.MURF_API_KEY='fixture'
  process.env.GROQ_VOICE_API_KEY='fixture'
  t.after(()=>{delete process.env.MURF_API_KEY})
  await status().set('Authorization','Bearer demo').expect(200,{configured:true})
  const hosts=[]
  t.mock.method(globalThis,'fetch',async url=>{
    hosts.push(new URL(url).hostname)
    return new Response('busy',{status:503})
  })
  serverKey='fixture'
  await transcribe().send(wav()).expect(200,{text:'नमस्ते दुनिया',language:'auto'})
  assert.deepEqual(hosts,['in.api.murf.ai','api.groq.com'])
  assert.equal(calls.length,1)
})
