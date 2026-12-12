// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { encodeVoice, voiceWav } from './dictation'
import { VoiceDraft } from './VoiceDraft'

let root: Root
let host: HTMLDivElement
const stop = vi.fn()
const onActive = vi.fn(), onText = vi.fn(), onError = vi.fn()
const microphone = vi.fn()
const transcribe = vi.fn()
const click = async (selector = 'button') => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click())

beforeEach(async () => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('codic', { api: { transcribe } })
  vi.stubGlobal('OfflineAudioContext', class {
    async decodeAudioData() {
      return { numberOfChannels: 2, getChannelData: (i: number) => Float32Array.of(i === 0 ? 1 : 0, -1) }
    }
  })
  vi.stubGlobal('MediaRecorder', class {
    mimeType = 'audio/webm'
    state = 'inactive'
    onstop!: () => void
    ondataavailable!: (event: { data: Blob }) => void
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      this.ondataavailable({ data: new Blob(['clip']) })
      queueMicrotask(() => this.onstop())
    }
  })
  microphone.mockResolvedValue({ getTracks: () => [{ stop }] })
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: microphone }, configurable: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<VoiceDraft disabled={false} {...{ onActive, onText, onError }} />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  Reflect.deleteProperty(navigator, 'mediaDevices')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('writes bounded mono PCM16 WAV with correct container and sample lengths', async () => {
  const bytes = encodeVoice(Float32Array.of(-2, 0, 2))
  const view = new DataView(bytes.buffer)
  expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
  expect(view.getUint32(4, true)).toBe(42)
  expect(view.getUint32(24, true)).toBe(16000)
  expect(view.getUint32(40, true)).toBe(6)
  expect([44, 46, 48].map(i => view.getInt16(i, true))).toEqual([-32768, 0, 32767])
  expect(() => encodeVoice(new Float32Array(0))).toThrow()
  expect(() => encodeVoice(new Float32Array(960001))).toThrow()
  const mixed = await voiceWav(new Blob(['stereo']))
  expect(new DataView(mixed.buffer).getInt16(44, true)).toBe(16384)
})

it('stops the microphone before review and only transcribes after the separate action', async () => {
  transcribe.mockResolvedValueOnce('Draft only')
  await click()
  expect(onActive).toHaveBeenCalledWith(true)
  expect(microphone).toHaveBeenCalledWith({ audio: { channelCount: 1 }, video: false })
  await click()
  expect(stop).toHaveBeenCalledOnce()
  expect(transcribe).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Transcribe with Gemini')
  await click()
  expect(transcribe).toHaveBeenCalledOnce()
  expect(onText).toHaveBeenCalledWith('Draft only')
  expect(onActive).toHaveBeenLastCalledWith(false)
})

it('closes the stream on time limit and discards audio without upload', async () => {
  vi.useFakeTimers()
  await click()
  await act(async () => vi.advanceTimersByTimeAsync(60000).then(() => {}))
  expect(stop).toHaveBeenCalledOnce()
  await click('[aria-label="Discard voice draft"]')
  expect(transcribe).not.toHaveBeenCalled()
  expect(onText).not.toHaveBeenCalled()
})

it('disposes of late audio permission after leaving the composer', async () => {
  let allow!: () => void
  microphone.mockImplementationOnce(() => new Promise(resolve => { allow = () => resolve({ getTracks: () => [{ stop }] }) }))
  await click()
  await act(async () => root.render(null))
  await act(async () => allow())
  expect(stop).toHaveBeenCalledOnce()
  expect(transcribe).not.toHaveBeenCalled()
})

it('recovers from permission denial and supports retry after transcription failure', async () => {
  microphone.mockRejectedValueOnce(new Error('denied'))
  await click()
  expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('Microphone unavailable'))
  await click()
  await click()
  transcribe.mockRejectedValueOnce(new Error('Service offline')).mockResolvedValueOnce('Recovered')
  await click()
  expect(onError).toHaveBeenLastCalledWith('Service offline')
  await click()
  expect(onText).toHaveBeenCalledWith('Recovered')
})
