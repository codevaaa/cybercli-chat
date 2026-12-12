const RATE = 16_000
export const DURATION = 60

/** 16 kHz mono PCM16 avoids sending browser-specific recorder containers to the model. */
export function encodeVoice(samples: Float32Array): Uint8Array {
  if (!samples.length || samples.length > RATE * DURATION) throw new Error('Record up to one minute of speech.')
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const label = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at)
  label(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  label(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(v * 32768))), true))
  return bytes
}

export async function voiceWav(recording: Blob) {
  const decoder = new OfflineAudioContext(1, 1, RATE)
  const audio = await decoder.decodeAudioData(await recording.arrayBuffer())
  const samples = audio.getChannelData(0).slice(0, RATE * DURATION)
  if (audio.numberOfChannels > 1) {
    const right = audio.getChannelData(1)
    for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] + right[i]) / 2
  }
  return encodeVoice(samples)
}
