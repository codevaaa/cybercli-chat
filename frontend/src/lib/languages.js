export const LANGUAGES = [
  { name: 'English (United States)', code: 'EN' },
  { name: 'Français (France)', code: 'FR' },
  { name: 'Deutsch (Deutschland)', code: 'DE' },
  { name: 'हिन्दी (भारत)', code: 'HI' },
  { name: 'Bahasa Indonesia', code: 'ID' },
  { name: 'Italiano (Italia)', code: 'IT' },
  { name: '日本語 (日本)', code: 'JA' },
  { name: '한국어 (대한민국)', code: 'KO' },
  { name: 'Português (Brasil)', code: 'PT' },
  { name: 'Español (Latinoamérica)', code: 'ES' },
  { name: 'Español (España)', code: 'ES-ES' },
  { name: 'اردو (پاکستان)', code: 'UR' }
]
export const languageName = code => LANGUAGES.find(row=>row.code===code)?.name || code

const locales = { EN:'en-US', HI:'hi-IN', FR:'fr-FR', DE:'de-DE', ID:'id-ID', ES:'es-419', 'ES-ES':'es-ES', IT:'it-IT', JA:'ja-JP', KO:'ko-KR', PT:'pt-BR', UR:'ur-PK' }
export const speechLocale = code => locales[code?.toUpperCase()] || 'en-US'
