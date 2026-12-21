import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import VoiceChatPage from './VoiceChatPage'
import tts from '../../lib/tts'
import { recordTurn, transcribeTurn } from '../../lib/voiceInput'

vi.mock('../../lib/api', () => ({ API_BASE: '/api/v1', getFreshToken: async () => 'session' }))
vi.mock('framer-motion', () => ({ useReducedMotion: () => true, motion: {
  div: ({ animate, transition, ...props }) => <div {...props} />,
} }))

let host: HTMLDivElement
let root: Root
const stopTrack = vi.fn()
const api = vi.fn()
const devices = { getUserMedia: vi.fn() }
const mic = { getTracks: () => [{ stop: stopTrack }] }
class Recorder {
  static isTypeSupported = (type:string) => type.includes('webm')
  state = 'inactive'
  ondataavailable: (e: {data: Blob}) => void
  onstop: () => void
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable({ data: new Blob(['test']) })
    this.onstop()
  }
}

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('tts_provider','gemini')
  vi.clearAllMocks()
  tts.retryAt = 0
  devices.getUserMedia.mockResolvedValue(mic)
  vi.stubGlobal('navigator', { mediaDevices: devices })
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('SpeechRecognition', class {})
  vi.stubGlobal('fetch', api)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><VoiceChatPage /></MemoryRouter>))
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function click(label:string) {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)
  expect(button?.disabled, label).toBe(false)
  await act(async () => button.click())
}

async function startLongNote() {
  vi.useFakeTimers()
  vi.stubGlobal('FileReader', class {
    onload: () => void
    result = 'data:audio/webm;base64,dGVzdA=='
    readAsDataURL() { this.onload() }
  })
  await click('Long voice note')
  expect(api.mock.calls[0][0]).toBe('/api/v1/tts/stt/status')
}

it('checks server availability before asking for microphone access', async () => {
  api.mockResolvedValueOnce(Response.json({ configured: false }))
  await startLongNote()
  expect(host.textContent).toContain('Long notes are unavailable')
  expect(devices.getUserMedia).not.toHaveBeenCalled()
})

it('renders ordered long note previews and interrupts a reply before playback', async () => {
  let respond
  api.mockResolvedValueOnce(Response.json({ configured: true }))
    .mockResolvedValueOnce(Response.json({ text: 'part one' }))
    .mockResolvedValueOnce(Response.json({ text: 'part two' }))
    .mockReturnValueOnce(new Promise(resolve => { respond = resolve }))
  await startLongNote()
  await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
  expect(api).toHaveBeenCalledTimes(2)
  expect(JSON.parse(api.mock.calls[1][1].body).provider).toBeUndefined()
  expect(host.querySelector('[role=log]').textContent).toContain('part one')
  await click('Send recording')
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(api.mock.calls[3][0]).toBe('/api/v1/completions')
  expect(JSON.parse(api.mock.calls[3][1].body).messages.at(-1).content).toBe('part one part two')
  await click('Interrupt reply')
  expect(api.mock.calls[3][1].signal.aborted).toBe(true)
  await act(async () => respond(new Response('data: {"type":"token","content":"Stale!"}\n\n')))
  expect(host.textContent).not.toContain('Stale!')
  expect(api).toHaveBeenCalledTimes(4)
  await click('Record turn')
  await click('Cancel turn')
})

it('cancels a pending clip upload and discards stale partial text', async () => {
  let respond
  api.mockResolvedValueOnce(Response.json({ configured: true }))
    .mockReturnValueOnce(new Promise(resolve => { respond = resolve }))
  await startLongNote()
  await act(async () => { await vi.advanceTimersByTimeAsync(21000) })
  expect(api).toHaveBeenCalledTimes(2)
  await click('Cancel turn')
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(api.mock.calls[1][1].signal.aborted).toBe(true)
  await act(async () => respond(Response.json({ text: 'discard this' })))
  await act(async () => { await vi.advanceTimersByTimeAsync(45000) })
  expect(api).toHaveBeenCalledTimes(2)
  expect(host.textContent).not.toContain('discard this')
})

it('stops recording on a Whisper quota failure', async () => {
  api.mockResolvedValueOnce(Response.json({ configured: true }))
    .mockResolvedValueOnce(Response.json({}, { status: 429 }))
  await startLongNote()
  await act(async () => { await vi.advanceTimersByTimeAsync(10001) })
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('Speech quota reached')
  expect(api).toHaveBeenCalledTimes(2)
})

it('ends Whisper capture after 45 seconds and ignores silence', async () => {
  api.mockResolvedValueOnce(Response.json({ configured: true }))
  for (let i=0; i<5; i++) api.mockResolvedValueOnce(Response.json({ text: '' }))
  await startLongNote()
  await act(async () => { await vi.advanceTimersByTimeAsync(46000) })
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('No speech detected')
  expect(api).toHaveBeenCalledTimes(6)
})

it('sends only after confirmation and routes a spoken turn to chat and Gemini playback', async () => {
  api.mockResolvedValueOnce(Response.json({ text: 'नमस्ते' }))
    .mockResolvedValueOnce(new Response('data: {"type":"token","content":"Hello!"}\n\ndata: [DONE]\n\n'))
    .mockResolvedValueOnce(new Response('speech'))
  const play = vi.spyOn(tts, 'playAudio').mockResolvedValueOnce(true)
  await click('Record a voice note')
  expect(api).not.toHaveBeenCalled()
  await click('Send recording')
  await act(async () => { await vi.waitFor(() => expect(play).toHaveBeenCalledOnce()) })
  play.mockRestore()
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(api.mock.calls.map(([url]) => url)).toEqual(['/api/v1/tts/stt','/api/v1/completions','/api/v1/tts'])
  for (const [, options] of api.mock.calls) expect(options.headers.Authorization).toBe('Bearer session')
  expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({ audio_base64:'dGVzdA==', mime_type:'audio/webm' })
  expect(JSON.parse(api.mock.calls[1][1].body).messages.at(-1).content).toBe('नमस्ते')
  expect(JSON.parse(api.mock.calls[2][1].body).text).toBe('Hello!')
  expect(host.querySelector('[role=log]').textContent).toContain('Hello!')
})

it('discards cancelled turns and releases the microphone on exit', async () => {
  await click('Record a voice note')
  await click('Cancel turn')
  await click('Record turn')
  await click('End session')
  expect(stopTrack).toHaveBeenCalledTimes(2)
  expect(api).not.toHaveBeenCalled()
})

it('releases late microphone permissions after cancellation', async () => {
  const controller = new AbortController()
  const turn = recordTurn({signal:controller.signal, onStart:vi.fn(), onSending:vi.fn()})
  controller.abort()
  await expect(turn).rejects.toMatchObject({ name: 'AbortError' })
  expect(stopTrack).toHaveBeenCalledOnce()
})

it('limits recording to 45 seconds', async () => {
  vi.useFakeTimers()
  const turn = recordTurn({signal:new AbortController().signal, onStart:vi.fn(), onSending:vi.fn()})
  await vi.advanceTimersByTimeAsync(45000)
  expect((await turn).size).toBe(4)
  expect(stopTrack).toHaveBeenCalledOnce()
})

it.each([[401, 'Sign in'], [429, 'quota'], [503, 'Transcription unavailable'], [200, 'No speech']])('gives an actionable input error for %s', async (status, message) => {
  api.mockResolvedValueOnce(Response.json({ text: '' }, { status }))
  await expect(transcribeTurn(new Blob(['hello']), new AbortController().signal)).rejects.toThrow(String(message))
})

it('backs off temporarily after quota errors while preserving the chosen provider', async () => {
  vi.useFakeTimers()
  api.mockResolvedValueOnce(new Response(null, { status:429, headers:{'Retry-After':'10'} }))
    .mockResolvedValueOnce(new Response('voice'))
  tts.stopped = false
  expect(await tts.fetchGeminiAudio('hello')).toBeNull()
  expect(await tts.fetchGeminiAudio('hello')).toBeNull()
  expect(api).toHaveBeenCalledOnce()
  expect(tts.currentProvider).toBe('auto')
  vi.advanceTimersByTime(10001)
  expect((await tts.fetchGeminiAudio('hello')).size).toBe(5)
})

it('discards a pending session before microphone permission arrives', async () => {
  let allow
  devices.getUserMedia.mockReturnValueOnce(new Promise(resolve => { allow = resolve }))
  await click('Record a voice note')
  await click('Cancel turn')
  await act(async () => allow(mic))
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(api).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Record turn')
})

it('switches to browser recognition after a quota error, then mutes and resumes', async () => {
  api.mockResolvedValueOnce(Response.json({}, { status:429 }))
  await click('Record a voice note')
  await click('Send recording')
  await act(async () => { await vi.waitFor(() => expect(api).toHaveBeenCalledOnce()) })
  const stop = vi.fn()
  let current
  vi.stubGlobal('SpeechRecognition', class {
    start() { current = this; this.onstart() }
    stop = stop
    onstart: () => void
  })
  vi.useFakeTimers()
  await click('Switch to hands-free browser input')
  await act(async () => { await vi.advanceTimersByTimeAsync(301) })
  expect(current.continuous).toBe(true)
  const first = current
  await act(async () => current.onresult({ resultIndex:0, results:[[{ transcript:'testing' }]] }))
  expect(host.querySelector('[role=log]').textContent).toContain('testing')
  await click('Mute')
  expect(stop).toHaveBeenCalledOnce()
  expect(host.textContent).not.toContain('testing')
  await click('Unmute')
  expect(current).not.toBe(first)
  await act(async () => current.onerror({ error:'not-allowed' }))
  expect(host.textContent).toContain('Microphone access denied')
})

it('uses browser synthesis on failure, then retries Gemini and applies speed locally', async () => {
  tts.setProvider('gemini')
  const browserSpeak = vi.fn(utterance => utterance.onend())
  vi.stubGlobal('speechSynthesis', { speak:browserSpeak, cancel:vi.fn(), getVoices:() => [{name:'Jenny',lang:'en'}] })
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text:string) {} })
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL:() => 'blob:test', revokeObjectURL:revoke })
  const rates:number[] = []
  vi.stubGlobal('Audio', class {
    playbackRate:number
    onended: () => void
    async play() { rates.push(this.playbackRate); this.onended() }
  })
  api.mockResolvedValueOnce(new Response(null, { status:503 })).mockResolvedValueOnce(new Response('audio'))
  await act(async () => { tts.speak('Fallback') })
  expect(browserSpeak).toHaveBeenCalledOnce()
  expect(browserSpeak.mock.calls[0][0].text).toBe('Fallback')
  expect(tts.fallback).toBe(true)
  tts.retryAt = 0
  tts.setSpeed(1.5)
  await act(async () => { tts.speak('Recovered') })
  expect(rates).toEqual([1.5])
  expect(revoke).toHaveBeenCalledWith('blob:test')
  expect(tts.fallback).toBe(false)
  tts.setSpeed(1.15)
})

it('supports a microphone-free conversation and uses automatic speech routing',async()=>{
  await click('Send a message')
  expect(devices.getUserMedia).not.toHaveBeenCalled()
  expect(tts.currentProvider).toBe('auto')
  expect(host.querySelector('input[aria-label="Type a message"]')).toBeTruthy()
  await click('End session')
})

it('keeps Madhav on a male device voice even if a female voice is listed first',()=>{
  tts.setVoice('gemini_male_1')
  const voices=[{name:'Google UK English Female',lang:'en-GB'},{name:'Google UK English Male',lang:'en-GB'},{name:'Microsoft Madhur',lang:'hi-IN'}]
  expect(tts.pickBrowserVoice(voices,'नमस्ते')).toEqual(voices[2])
  expect(tts.pickBrowserVoice(voices,'Hello')).toEqual(voices[1])
  tts.setVoice('gemini_female')
  expect(tts.pickBrowserVoice(voices,'Hello')).toEqual(voices[0])
})
