import { GoogleGenAI } from '@google/genai'
import { getKey } from '../llm/keyPool.js'

// Gemini TTS returns raw 16-bit linear PCM at 24kHz mono.
// Wraps in a WAV RIFF container.
function createWavBuffer(pcmBuffer) {
  const numChannels = 1
  const sampleRate = 24000
  const bitsPerSample = 16
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8)
  const blockAlign = numChannels * (bitsPerSample / 8)
  const dataSize = pcmBuffer.length
  const wavSize = 44 + dataSize

  const wav = Buffer.alloc(wavSize)

  // RIFF chunk descriptor
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + dataSize, 4)
  wav.write('WAVE', 8)

  // fmt sub-chunk
  wav.write('fmt ', 12)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(numChannels, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(byteRate, 28)
  wav.writeUInt16LE(blockAlign, 32)
  wav.writeUInt16LE(bitsPerSample, 34)

  // data sub-chunk
  wav.write('data', 36)
  wav.writeUInt32LE(dataSize, 40)
  pcmBuffer.copy(wav, 44)

  return wav
}

// Voice ID → Gemini built-in voice name mapping
const VOICE_MAP = {
  // Female voices (warm, natural)
  gemini_female:   'Aoede',    // Bright, warm (Female) — DEFAULT
  gemini_female_2: 'Kore',     // Firm, precise (Female)
  gemini_female_3: 'Leda',     // Youthful, fresh (Female)
  gemini_female_4: 'Sulafat',  // Warm, resonant (Female)
  gemini_female_5: 'Zephyr',   // Breezy, light (Female)

  // Male voices (deep, authoritative)
  gemini_male_1: 'Algieba',  // Smooth male voice
  gemini_male_2: 'Puck',     // Upbeat, lively (Male)
  gemini_male_3: 'Fenrir',   // Bold, powerful (Male)
  gemini_male_4: 'Orus',     // Confident, direct (Male)
  gemini_male_5: 'Iapetus',  // Clear, informative (Male)

  // Mythological character voices
  saraswati: 'Aoede',   // Warm goddess voice
  lakshmi:   'Kore',
  madhav:    'Algieba', // Madhav
  ravan:     'Fenrir',  // Bold authoritative voice
  arjun:     'Puck',    // Swift energetic voice

  // Backward compatibility
  gemini_flash:  'Aoede',
  gemini_pro:    'Charon',
  mistral_large: 'Puck',
  ava:     'Aoede',
  nova:    'Kore',
  luna:    'Leda',
  orion:   'Charon',
  echo:    'Fenrir',
  sol:     'Aoede',
  cove:    'Orus',
  breeze:  'Zephyr',
}

function speechRequest(text, voiceId) {
  const voiceName = VOICE_MAP[voiceId] || VOICE_MAP[voiceId.toLowerCase()] || 'Aoede'
  return {
    model: process.env.GEMINI_TTS_MODEL?.trim() || 'gemini-3.1-flash-tts-preview',
    contents: [{ parts: [{ text }] }],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  }
}

// Use streaming REST so an interruption aborts the underlying provider request.
export async function* geminiSpeech(text, voiceId, signal) {
  const key = process.env.GEMINI_VOICE_API_KEY?.trim() || getKey('gemini')
  if (!key) throw new Error('No Gemini voice key')
  const direction = voiceId === 'gemini_male_1'
    ? 'Speak warmly in a gentle male voice, softly melodic, reassuring and unhurried.'
    : 'Use a warm, relaxed conversational tone with natural pauses.'
  const {model,contents,config} = speechRequest(direction+' Read only the following words in their original language:\n'+text,voiceId)
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'+encodeURIComponent(model)+':streamGenerateContent?alt=sse'
  const response = await fetch(url, {
    method:'POST', signal, redirect:'error',
    headers:{'x-goog-api-key':key,'Content-Type':'application/json'},
    body:JSON.stringify({contents,generationConfig:config}),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Gemini speech unavailable')
  }
  const decoder = new TextDecoder()
  let pending = ''
  for await (const chunk of response.body) {
    pending += decoder.decode(chunk,{stream:true})
    if (pending.length>12*1024*1024) throw new Error('Audio event too large')
    const lines = pending.split('\n')
    pending = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (!data || data==='[DONE]') continue
      const event = JSON.parse(data)
      if (event.error) throw new Error('Gemini stream interrupted')
      for (const {inlineData} of event.candidates?.[0]?.content?.parts ?? []) {
        if (!inlineData?.data) continue
        if (!/^audio\/(l16|pcm)(;|$)/i.test(inlineData.mimeType || 'audio/l16')) throw new Error('Expected PCM')
        yield Buffer.from(inlineData.data, 'base64')
      }
    }
  }
  if (pending.trim()) throw new Error('Incomplete Gemini event')
}

export async function generateGeminiTTS(text, voiceId = 'gemini_flash', activeKey = process.env.GEMINI_VOICE_API_KEY?.trim() || getKey('gemini')) {
  if (!activeKey) throw new Error('Gemini API key not configured')
  const genAI = new GoogleGenAI({ apiKey: activeKey, httpOptions: { apiVersion: 'v1beta', timeout: 25_000 } })
  const response = await genAI.models.generateContent(speechRequest(text,voiceId))

  const inlineData = response.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
  if (!inlineData?.data) throw new Error('No audio data received from Gemini TTS')
  const audio = Buffer.from(inlineData.data, 'base64')
  if (audio.length > 44 && audio.toString('latin1', 0, 4) === 'RIFF' && audio.toString('latin1', 8, 12) === 'WAVE') return audio
  if (!audio.length || audio.length % 2 || (inlineData.mimeType && !/^audio\/(?:l16|pcm)(?:;|$)/i.test(inlineData.mimeType))) {
    throw new Error('Unsupported audio response')
  }
  return createWavBuffer(audio)
}
