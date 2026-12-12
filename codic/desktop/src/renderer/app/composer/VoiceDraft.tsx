import { useEffect, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { DURATION, voiceWav } from './dictation'

type Phase = 'idle' | 'request' | 'listening' | 'review' | 'transcribing'

export function VoiceDraft({ disabled, needsSignIn, onText, onError, onActive }: {
  disabled: boolean
  needsSignIn?: boolean
  onText(text: string): void
  onError(text: string): void
  onActive(active: boolean): void
}) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [seconds, setSeconds] = useState(0)
  const generation = useRef(0)
  const release = useRef<() => void>(() => {})
  const clip = useRef<Blob | null>(null)
  const discard = () => {
    generation.current++
    release.current()
    release.current = () => {}
    clip.current = null
    setPhase('idle')
    onActive(false)
  }
  useEffect(() => () => { generation.current++; release.current(); clip.current = null }, [])
  const record = async () => {
    if (needsSignIn) { window.location.hash = '#/login'; return }
    const id = ++generation.current
    onError('')
    onActive(true)
    setPhase('request')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false })
      const close = () => stream.getTracks().forEach(track => track.stop())
      if (id !== generation.current) { close(); return }
      release.current = close
      const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 48_000 })
      const chunks: Blob[] = []
      recorder.ondataavailable = e => { if (e.data.size && id === generation.current) chunks.push(e.data) }
      recorder.onerror = () => { if (id === generation.current) { discard(); onError('Recording stopped. Check your microphone.') } }
      recorder.onstop = () => {
        if (id !== generation.current) return
        release.current()
        if (!chunks.length) { discard(); onError('No audio recorded. Try again.'); return }
        clip.current = new Blob(chunks, { type: recorder.mimeType })
        setPhase('review')
      }
      recorder.start()
      const start = Date.now()
      setSeconds(0)
      setPhase('listening')
      const clock = window.setInterval(() => setSeconds(Math.min(DURATION, Math.floor((Date.now() - start) / 1000))), 250)
      const limit = window.setTimeout(() => release.current(), DURATION * 1000)
      release.current = () => {
        window.clearTimeout(limit)
        window.clearInterval(clock)
        if (recorder.state !== 'inactive') recorder.stop()
        close()
        release.current = () => {}
      }
    } catch {
      if (id === generation.current) { discard(); onError('Microphone unavailable. Check the audio input and app permissions.') }
    }
  }
  const transcribe = async () => {
    if (!clip.current) return
    const id = generation.current
    setPhase('transcribing')
    onError('')
    try {
      const audio = await voiceWav(clip.current)
      if (id !== generation.current) return
      const text = await window.codic.api.transcribe(audio)
      if (id !== generation.current) return
      discard()
      onText(text)
    } catch (error) {
      if (id === generation.current) {
        setPhase('review')
        onError(error instanceof Error ? error.message : 'Could not transcribe this recording.')
      }
    }
  }
  if (phase === 'idle') return <button className="cx-icon-button" type="button" disabled={disabled} aria-label="Dictate" title="Record a voice draft (up to 60 seconds)" onClick={() => void record()}><Icon name="mic" /></button>
  return <div className="cx-voice" role="group" aria-label="Voice draft">
    {phase === 'request' && <span role="status">Opening microphone…</span>}
    {phase === 'listening' && <button className="cx-chip on" type="button" onClick={() => release.current()}><Icon name="stop" size={14} />Stop · {seconds}s</button>}
    {phase === 'review' && <button className="cx-chip on" type="button" title="Send this recording to Codeva and Gemini for transcription" onClick={() => void transcribe()}>Transcribe with Gemini</button>}
    {phase === 'transcribing' && <span role="status">Transcribing…</span>}
    <button className="cx-link" type="button" aria-label="Discard voice draft" onClick={discard}><Icon name="close" /></button>
  </div>
}
