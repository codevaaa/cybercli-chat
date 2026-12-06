// Sentence spans over the original text. Offsets are UTF-16 indexes so they
// match String.prototype.slice and DOM Range offsets.
const PATTERN = /[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/gu

export function splitSentences(text) {
  const spans = []
  for (const match of String(text).matchAll(PATTERN)) {
    if (!match[0].trim()) continue
    const start = match.index
    spans.push({ start, end: start + match[0].trimEnd().length })
  }
  return spans
}

// FNV-1a, 32 bit. The hash only keys a per-field cache, so collisions cost a
// stale result at worst; the sentence text is also stored and compared.
export function hashText(value) {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(36)
}
