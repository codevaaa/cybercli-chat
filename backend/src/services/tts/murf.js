const voices = {
  gemini_female: 'Pooja',
  gemini_female_2: 'Rachna',
  gemini_male_1: 'Pranav',
}

// Murf labels the PCM stream audio/wav even when no RIFF header is present.
export async function* murfSpeech(text, agent, signal) {
  const key = process.env.MURF_API_KEY?.trim()
  if (!key || !Object.hasOwn(voices, agent) || text.length > 3000) throw new Error('Murf unavailable')
  const response = await fetch('https://global.api.murf.ai/v1/speech/stream', {
    method: 'POST', signal, redirect: 'error',
    headers: { 'api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text, voiceId: voices[agent], model: 'falcon-2.1', sampleRate: 24000, format: 'PCM',
      // Slightly softer delivery without changing the audio sample rate.
      rate: agent==='gemini_male_1' ? -4 : -2, pitch: agent==='gemini_male_1' ? 2 : 0,
      locale: /[\u0900-\u097f]/u.test(text) ? 'hi-IN' : 'en-IN',
    }),
  })
  if (!response.ok || !/^(audio\/|application\/octet-stream)/i.test(response.headers.get('content-type') || '')) {
    await response.body?.cancel()
    throw new Error('Murf unavailable')
  }
  yield* response.body
}

export async function murfTranscript(audio, mime, signal) {
  const body = new FormData()
  body.set('model','finch_indic_1.0')
  body.set('file',new Blob([audio],{type:mime}),'turn.'+mime.slice(6))
  const response = await fetch('https://in.api.murf.ai/v1/transcription/speech-to-text',{
    method:'POST', body, signal, redirect:'error', headers:{'api-key':process.env.MURF_API_KEY.trim()},
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Audio unavailable')
  }
  const result = await response.json()
  if (typeof result.text!=='string') throw new Error('Invalid transcript')
  return {text:result.text.trim().slice(0,1600),language:result.language_code || 'auto'}
}
