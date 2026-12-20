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

export async function transcribeTurn(clip, signal) {
  const token = await getFreshToken()
  if (!token) throw new Error('Sign in again to use Gemini transcription.')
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
    body: JSON.stringify({ audio_base64: audio, mime_type: clip.type.split(';')[0] }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]),
  })
  if (response.status === 401) throw new Error('Sign in again to use Gemini transcription.')
  if (response.status === 429) throw new Error('Speech quota reached. Try again later or switch to browser input.')
  if (!response.ok) throw new Error('Gemini transcription unavailable. Try browser input.')
  const { text } = await response.json()
  if (typeof text !== 'string' || !text.trim()) throw new Error('No speech detected. Please try again.')
  return text.trim()
}
