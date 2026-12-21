export const VOICE_MODELS = [
  {
    id: 'gemini_female',
    label: 'Saraswati',
    subtitle: 'Goddess of Knowledge',
    desc: 'Warm, empathetic, divine feminine voice',
    color: '#4285F4',
    orbColors: ['#4285F4', '#1A73E8', '#74AAFF'],
    geminiVoice: 'Aoede',
  },
  {
    id: 'gemini_female_2',
    label: 'Lakshmi',
    subtitle: 'Goddess of Prosperity',
    desc: 'Warm, reassuring and practical',
    color: '#F59E0B',
    orbColors: ['#F59E0B', '#D97706', '#FCD34D'],
    geminiVoice: 'Kore',
  },
  {
    id: 'gemini_male_1',
    label: 'Madhav',
    subtitle: 'The Omniscient',
    desc: 'Gentle male voice with a calm, melodic cadence',
    color: '#8B5CF6',
    orbColors: ['#8B5CF6', '#6D28D9', '#DDD6FE'],
    geminiVoice: 'Algieba',
  },
]

export function savedVoiceIndex() {
  const index = Number(localStorage.getItem('voice_page_index'))
  return Number.isInteger(index) && VOICE_MODELS[index] ? index : 0
}
