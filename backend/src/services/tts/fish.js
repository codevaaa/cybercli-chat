// One process-local pool per service. Never expose upstream response bodies or keys.
const voices = {
  gemini_female: 'SARASWATI',
  gemini_female_2: 'LAKSHMI',
  gemini_male_1: 'MADHAV',
}
export const agentIds = Object.keys(voices)
const cooldowns = new Map()
let cursor = 0
export function fishKeys(advance=true) {
  const keys = [...new Set([1,2,3].map(i => process.env['FISH_AUDIO_API_KEY_' + i]?.trim()).filter(Boolean))]
  if (!keys.length) return []
  const offset = cursor % keys.length
  if (advance) cursor++
  return keys.slice(offset).concat(keys.slice(0, offset)).filter(key => (cooldowns.get(key) ?? 0) <= Date.now())
}

export function pauseKey(key, status) {
  if ([401,403].includes(status)) cooldowns.set(key, Date.now()+60000)
}

export async function* fishSpeech(text, agent, signal) {
  const model = process.env.FISH_AUDIO_TTS_MODEL?.trim() || 's3-pro-free'
  if (!['s3-pro-free','s3-pro','s2.1-pro','s2-pro'].includes(model)) throw new Error('Unknown Fish model')
  const reference = process.env['FISH_AUDIO_VOICE_'+voices[agent]]?.trim()
  // The provider default may switch speakers. Never substitute it for Madhav.
  if (agent === 'gemini_male_1' && !reference) throw new Error('Voice reference unavailable')
  const payload = {
    text, format:'pcm', sample_rate:24000, latency:model==='s3-pro-free'?'balanced':'low',
    ...(reference ? {reference_id:reference} : {}),
  }
  for (const key of fishKeys()) {
    const response = await fetch('https://api.fish.audio/v1/tts', {
      method:'POST', redirect:'error', signal,
      headers:{Authorization:'Bearer '+key, 'Content-Type':'application/json', model},
      body:JSON.stringify(payload),
    })
    if (!response.ok || !/^(audio\/|application\/octet-stream)/i.test(response.headers.get('content-type') || '')) {
      await response.body?.cancel()
      pauseKey(key, response.status)
      if ([401,403].includes(response.status)) continue
      // Quota and billing failures apply to the team, don't cycle its other keys.
      throw new Error('Fish speech unavailable')
    }
    yield* response.body
    return
  }
  throw new Error('No available Fish key')
}
