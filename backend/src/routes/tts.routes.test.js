import { test, mock, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'

const calls = []
let serverKey
let response

mock.module('../middleware/auth.js', { exports: {
  optionalAuth: (_req, _res, next) => next(),
  requireAuth: (req, res, next) => req.headers.authorization === 'Bearer demo'
    ? next() : res.status(401).json({ error: 'Unauthorized' }),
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
  calls.length = 0
  serverKey = 'fixture'
  response = { candidates: [{ content: { parts: [{ text: '  नमस्ते दुनिया\n' }] } }] }
})

test('speech output still serves WAV and signals browser fallback when unconfigured', async () => {
  const speak = () => request(app).post('/api/v1/tts')
  response = { candidates: [{ content: { parts: [{ inlineData: { data: 'AAAAAA==' } }] } }] }
  await speak().send({ text: ' ' }).expect(400)
  await speak().send({ text: {} }).expect(400)
  await speak().send({ text: 'hello', speed: {} }).expect(400)
  await speak().send({ text: 'hello', voice_id: false }).expect(400)
  const spoken = await speak().send({ text: 'hello', speed: 1.25 }).expect('Content-Type', 'audio/wav')
    .expect('Cache-Control', 'private, no-store').expect(200)
  assert.equal(Number(spoken.headers['content-length']), 48)
  assert.equal(calls[0].input.config.speechConfig.speakingRate, 1.25)
  serverKey = null
  const result = await speak().send({ text: 'hello' }).expect(503)
  assert.equal(result.body.fallback, 'browser')
})

test('speech synthesis masks upstream errors and retains the browser fallback', async () => {
  for (const status of [403, 500]) {
    response = Object.assign(new Error('upstream private detail'), { status })
    const result = await request(app).post('/api/v1/tts').send({ text: 'hello' }).expect(status === 403 ? 503 : 502)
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
  assert.deepEqual(options, { apiKey: serverKey, httpOptions: { timeout: 25000 } })
  assert.equal(input.model, 'gemini-2.5-flash')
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
    .expect(502, { error: 'Speech transcription is temporarily unavailable.' })
})
