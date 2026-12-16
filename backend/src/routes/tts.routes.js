import { Router } from 'express'
import { requireAuth, optionalAuth } from '../middleware/auth.js'
import { generateGeminiTTS } from '../services/tts/gemini-tts.js'
import { getKey } from '../services/llm/keyPool.js'

const router = Router()

const VALID_VOICES = new Set([
  'gemini_female', 'gemini_female_2', 'gemini_female_3', 'gemini_female_4', 'gemini_female_5',
  'gemini_male_1', 'gemini_male_2', 'gemini_male_3', 'gemini_male_4', 'gemini_male_5',
  'saraswati', 'lakshmi', 'madhav', 'ravan', 'arjun',
  'gemini_flash', 'gemini_pro', 'mistral_large',
  'ava', 'nova', 'luna', 'orion', 'echo', 'sol', 'cove', 'breeze'
])

router.post('/', optionalAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store')
  const { text, voice_id = 'gemini_female', speed = 1.0 } = req.body ?? {}
  if (typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' })
  }
  if (typeof voice_id !== 'string' || !Number.isFinite(speed)) {
    return res.status(400).json({ error: 'Provide a voice name and a numeric playback speed.' })
  }
  const clientApiKey = req.headers['x-gemini-api-key']
  const serverApiKey = clientApiKey || getKey('gemini')

  // Check if Gemini key is available at all (server or client)
  if (!serverApiKey) {
    // Return 503 with a clear code so frontend can fall back to browser TTS
    return res.status(503).json({
      error: 'TTS_KEY_UNAVAILABLE',
      message: 'Gemini TTS key not configured — use browser TTS fallback',
      fallback: 'browser'
    })
  }

  try {
    const voiceLower = voice_id.toLowerCase()
    const resolvedVoice = VALID_VOICES.has(voiceLower) ? voiceLower : 'gemini_female'

    const audioBuffer = await generateGeminiTTS(text.trim(), resolvedVoice, speed, serverApiKey)

    // Send WAV — browsers can decode WAV natively without any codec
    res.setHeader('Content-Type', 'audio/wav')
    res.setHeader('Content-Length', audioBuffer.length)
    res.send(audioBuffer)
  } catch (error) {
    // On Gemini API failure, also signal browser fallback
    if (/key not configured|API_KEY/i.test(error?.message || '') || error?.status === 403 || error?.status === 401) {
      return res.status(503).json({
        error: 'TTS_KEY_UNAVAILABLE',
        message: 'Speech synthesis is unavailable. Use browser speech instead.',
        fallback: 'browser'
      })
    }
    res.status(502).json({ error: 'Speech synthesis is temporarily unavailable.', fallback: 'browser' })
  }
})

router.post('/stt', requireAuth, async (req, res) => {
  try {
    const { audio_base64, mime_type = 'audio/webm' } = req.body ?? {}
    if (typeof audio_base64 !== 'string' || !audio_base64 || audio_base64.length > 8 * 1024 * 1024 ||
        !['audio/wav', 'audio/webm', 'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/flac'].includes(mime_type)) {
      return res.status(400).json({ error: 'Provide a supported audio recording up to 6 MiB.' })
    }
    const audio = Buffer.from(audio_base64, 'base64')
    if (audio.toString('base64') !== audio_base64 || (mime_type === 'audio/wav' &&
        (audio.length <= 44 || audio.toString('latin1', 0, 4) !== 'RIFF' || audio.toString('latin1', 8, 12) !== 'WAVE'))) {
      return res.status(400).json({ error: 'Invalid recording.' })
    }
    res.setHeader('Cache-Control', 'private, no-store')

    const apiKey = getKey('gemini')
    if (!apiKey) {
      return res.status(503).json({ error: 'Gemini API key not configured for STT' })
    }

    const { GoogleGenAI } = await import('@google/genai')
    const genAI = new GoogleGenAI({ apiKey, httpOptions: { timeout: 25_000 } })

    const response = await genAI.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [{
        parts: [
          { inlineData: { mimeType: mime_type, data: audio_base64 } },
          { text: 'Transcribe this audio accurately. Return ONLY the transcribed text, nothing else. If the audio is in a non-English language, transcribe it in that language.' }
        ]
      }],
    })

    const text = response.candidates?.[0]?.content?.parts?.[0]?.text || ''
    res.json({ text: text.trim(), language: 'auto' })
  } catch {
    res.status(502).json({ error: 'Speech transcription is temporarily unavailable.' })
  }
})

export default router

