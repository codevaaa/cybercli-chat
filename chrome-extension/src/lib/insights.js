const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })
const words = new Intl.Segmenter(undefined, { granularity: 'word' })

// These are intentionally narrow English cues, never a model-generated score.
const clarityCues = [
  [/\bdue to the fact that\b/i, 'because'],
  [/\bin order to\b/i, 'to'],
  [/\bat this point in time\b/i, 'now'],
  [/\bin the event that\b/i, 'if'],
  [/\bfor the purpose of\b/i, 'for'],
  [/\bon a daily basis\b/i, 'daily'],
  [/\bhas the ability to\b/i, 'can'],
  [/\bwith regard to\b/i, 'about'],
]
const toneCues = [
  [/\b(?:you must|you failed to|obviously|unacceptable|immediately|asap)\b|!{2,}/i,
    'Forceful', 'A request with a specific deadline can sound more collaborative.', 'diplomatic'],
  [/\b(?:i think maybe|perhaps|i was wondering|it might be|i just wanted to|possibly)\b/i,
    'Tentative', 'If the facts are certain, lead with the request or decision.', 'confident'],
  [/\b(?:thanks|thank you|i appreciate|happy to|please)\b/i,
    'Courteous', 'Keep the acknowledgement and make your next step clear.', 'direct'],
]

export function wordLimit(value) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n <= 3000 ? n : null
}

export function analyzeDraft(text, { audience = 'general', limit } = {}) {
  const budget = wordLimit(limit)
  const threshold = ({ academic: 30, expert: 30, executive: 20, casual: 20 })[audience] || 25
  const passages = []
  let count = 0, longest, longCount = 0, clarity, tone
  for (const { segment, index } of sentences.segment(text)) {
    const content = segment.trim()
    if (!content) continue
    const start = index + segment.length - segment.trimStart().length
    const length = Array.from(words.segment(content)).filter(token => token.isWordLike).length
    if (!length) continue
    const passage = { start, end: start + content.length, words: length, number: passages.length + 1 }
    passages.push(passage)
    count += length
    if (!longest || length > longest.words) longest = passage
    if (length > threshold) longCount++
    if (!clarity) {
      for (const [pattern, alternative] of clarityCues) {
        const match = content.match(pattern)
        if (!match) continue
        clarity = { passage, phrase: match[0], alternative }
        break
      }
    }
    for (let priority = 0; priority < (tone?.priority ?? toneCues.length); priority++) {
      const [pattern, label, guidance, mode] = toneCues[priority]
      const match = content.match(pattern)
      if (!match) continue
      tone = { passage, phrase: match[0], label, guidance, mode, priority }
      break
    }
  }
  const average = passages.length ? Math.round(count / passages.length * 10) / 10 : 0
  const measured = { words: count, sentences: passages.length, characters: text.length, readingSeconds: Math.ceil(count * 60 / 200) }
  return { measured, average, threshold, longest, longCount, clarity, tone, budget, remaining: budget ? budget - count : null }
}
