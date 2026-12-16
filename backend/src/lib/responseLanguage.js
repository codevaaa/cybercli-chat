const languages = new Map(Object.entries({
  en: 'US English', fr: 'French', de: 'German', hi: 'Hindi', id: 'Indonesian',
  it: 'Italian', ja: 'Japanese', ko: 'Korean', pt: 'Brazilian Portuguese',
  es: 'Latin American Spanish', 'es-es': 'Spanish from Spain', ur: 'Urdu'
}))

export function responseLanguage(code) {
  return typeof code === 'string' ? languages.get(code.toLowerCase()) : undefined
}
