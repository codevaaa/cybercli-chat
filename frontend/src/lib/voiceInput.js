import { API_BASE, getFreshToken } from './api.js'

export function recordingFormat() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder?.isTypeSupported) return null
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
    .find(type => MediaRecorder.isTypeSupported(type))
}

// A session owns one short turn at a time. Cancel discards the recording,
// including when microphone permission arrives after the user left the page.
export async function recordTurn({ signal, onStart, onSending }) {
  const mimeType = recordingFormat()
  if (!mimeType) throw new Error('Recording unavailable. Select browser input instead.')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  let timer
  let recorder
  const stop = () => {
    if (recorder?.state === 'recording') recorder.stop()
  }
  try {
    signal.throwIfAborted()
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
    const chunks = []
    const clip = await new Promise((resolve, reject) => {
      recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      recorder.onerror = () => reject(new Error('Recording failed. Check your microphone.'))
      recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }))
      recorder.start()
      signal.addEventListener('abort', stop, { once: true })
      timer = setTimeout(stop, 45000)
      onStart(stop)
    })
    signal.throwIfAborted()
    if (!clip.size || clip.size > 6 * 1024 * 1024) throw new Error('Try recording a shorter, audible phrase.')
    onSending()
    return clip
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    stream.getTracks().forEach(track => track.stop())
  }
}

export async function checkWhisper(signal) {
  const token = await getFreshToken()
  if (!token) throw new Error('Sign in again to use transcription.')
  const response = await fetch(`${API_BASE}/tts/stt/groq`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  })
  if (response.status === 401) throw new Error('Sign in again to use transcription.')
  if (!response.ok || (await response.json()).configured !== true) {
    throw new Error('Groq Whisper unavailable. Select Gemini or browser input.')
  }
}

// MediaRecorder timeslices can lack container headers. Start a new recorder
// on the same stream for each file and serialize uploads to preserve order.
export async function recordWhisperTurn({ signal, onStart, onSending, onPartial }) {
  const mimeType = recordingFormat()
  if (!mimeType) throw new Error('Recording unavailable. Select browser input instead.')
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const controller = new AbortController()
  const active = AbortSignal.any([signal, controller.signal])
  let released = false
  const release = () => {
    if (released) return
    released = true
    stream.getTracks().forEach(track => track.stop())
  }
  let timer, limit, recorder
  let finishing = false
  let transcript = ''
  let uploads = Promise.resolve()
  const stopClip = () => {
    clearTimeout(timer)
    if (recorder?.state === 'recording') recorder.stop()
  }
  const finish = () => {
    finishing = true
    stopClip()
  }
  try {
    active.throwIfAborted()
    limit = setTimeout(finish, 45000)
    let index = 0
    do {
      const chunks = []
      recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 })
      const clip = await new Promise((resolve, reject) => {
        const abort = () => reject(active.reason)
        active.addEventListener('abort', abort, { once: true })
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
        recorder.onerror = () => reject(new Error('Recording failed. Check your microphone.'))
        recorder.onstop = () => {
          active.removeEventListener('abort', abort)
          resolve(new Blob(chunks, { type: mimeType }))
        }
        recorder.start()
        timer = setTimeout(stopClip, 10000)
        if (index === 0) onStart(finish)
      })
      clearTimeout(timer)
      active.throwIfAborted()
      if (clip.size > 6 * 1024 * 1024) throw new Error('Try a shorter recording.')
      if (clip.size) {
        uploads = uploads.then(async () => {
          active.throwIfAborted()
          const part = await transcribeTurn(clip, active, 'groq')
          active.throwIfAborted()
          if (!part) return
          transcript = [transcript, part].filter(Boolean).join(' ')
          onPartial(transcript)
        }).catch(error => controller.abort(error))
      }
      index++
    } while (index < 5 && !finishing && stream.active !== false)
    clearTimeout(limit)
    release()
    onSending()
    await uploads
    active.throwIfAborted()
    if (!transcript) throw new Error('No speech detected. Please try again.')
    return transcript
  } finally {
    controller.abort()
    clearTimeout(limit)
    stopClip()
    release()
  }
}

export async function transcribeTurn(clip, signal, provider = 'gemini') {
  const token = await getFreshToken()
  signal.throwIfAborted()
  if (!token) throw new Error('Sign in again to use transcription.')
  const audio = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = () => reject(new Error('Could not read your recording.'))
    reader.readAsDataURL(clip)
  })
  signal.throwIfAborted()
  const response = await fetch(`${API_BASE}/tts/stt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio_base64: audio, mime_type: clip.type.split(';')[0],
      ...(provider === 'groq' ? { provider } : {}) }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
  })
  if (response.status === 401) throw new Error('Sign in again to use transcription.')
  if (response.status === 429) throw new Error('Speech quota reached. Try again later or switch to browser input.')
  if (!response.ok) throw new Error('Transcription unavailable. Try browser input.')
  const { text } = await response.json()
  if (typeof text !== 'string' || (!text.trim() && provider !== 'groq')) throw new Error('No speech detected. Please try again.')
  return text.trim()
}
