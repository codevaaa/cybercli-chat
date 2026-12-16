// DOM access for editable elements: eligibility, text reading, offset to
// rectangle mapping, and fix application.
const TEXT_INPUT_TYPES = new Set(['text', 'search', ''])
const BLOCK_TAGS = new Set(['DIV', 'P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'TR'])
// Autocomplete tokens that mark payment, credential and one-time-code fields.
const SENSITIVE_AUTOCOMPLETE = /(^|\s)(cc-[a-z-]+|one-time-code|[a-z-]*password)(\s|$)/i

export function isValueField(el) { return el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement }

// Walk out of the event target to the element that owns the editing surface.
export function resolveField(target) {
  if (!(target instanceof Element)) return null
  if (isValueField(target)) return target
  if (!target.isContentEditable) return null
  let root = target
  while (root.parentElement?.isContentEditable) root = root.parentElement
  return root
}

// Name/id/autocomplete hints that mark a field as holding secrets or payment data.
const SENSITIVE_FIELD = /password|passcode|passphrase|one.time.code|cc-|credit|card.?number|cvc|cvv|secret|token|api.?key|private.?key|\b(?:otp|pin|ssn)\b/i
export function isSensitiveField({ autocomplete = '', name = '', id = '', label = '', placeholder = '' } = {}) {
  return SENSITIVE_AUTOCOMPLETE.test(autocomplete) || SENSITIVE_FIELD.test(` ${name} ${id} ${label} ${placeholder}`)
}
const PRIVATE = '[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],[data-codic-ignore]'
export function isPrivateRegion(el) {
  for (let current = el; current; current = current.getRootNode()?.host) {
    if (current.closest(PRIVATE)) return true
  }
  return false
}

export function isCheckable(el) {
  if (!el || !el.isConnected) return false
  if (el instanceof HTMLInputElement) {
    if (!TEXT_INPUT_TYPES.has(el.type)) return false
  } else if (!(el instanceof HTMLTextAreaElement) && !el.isContentEditable) return false
  if (el.disabled || el.readOnly || el.getAttribute('aria-readonly') === 'true' || el.getAttribute('aria-hidden') === 'true') return false
  if (isPrivateRegion(el) || (el.isContentEditable && el.querySelector(PRIVATE))) return false
  if (el.matches(':disabled') || el.closest('form')?.querySelector('input[type=password]')) return false
  if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  const label = [el.getAttribute('aria-label'), ...[...(el.labels || [])].map(node => node.textContent),
    ...(el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map(id => el.getRootNode().getElementById(id)?.textContent)].join(' ')
  if (isSensitiveField({ autocomplete: el.getAttribute('autocomplete') || '', name: el.getAttribute('name') || '', id: el.id || '',
    label, placeholder: el.getAttribute('placeholder') || '' })) return false
  const style = el.ownerDocument.defaultView.getComputedStyle(el)
  if (style.visibility !== 'visible' || style.opacity === '0' || style.webkitTextSecurity !== 'none') return false
  const rect = el.getBoundingClientRect()
  return rect.width >= 40 && rect.height >= 16
}

// Deepest focused element, crossing open shadow roots.
export function deepActiveElement(root = document) {
  let active = root.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active
}

// contenteditable text is the concatenation of its text nodes, with a virtual
// newline at block and <br> boundaries. `segments` map offsets back to nodes.
export function readField(el) {
  if (isValueField(el)) return { text: el.value, segments: null }
  const segments = []
  let text = ''
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) {
      segments.push({ node, start: text.length, length: node.data.length })
      text += node.data
    } else if (node.tagName === 'BR' || BLOCK_TAGS.has(node.tagName)) {
      if (text && !text.endsWith('\n')) text += '\n'
    }
    node = walker.nextNode()
  }
  return { text, segments }
}

function locate(segments, offset, preferEnd) {
  for (const seg of segments) {
    if (offset > seg.start && offset < seg.start + seg.length) return { node: seg.node, offset: offset - seg.start }
    if (offset === seg.start + seg.length && preferEnd) return { node: seg.node, offset: seg.length }
    if (offset === seg.start && !preferEnd) return { node: seg.node, offset: 0 }
  }
  return null
}

export function rangeFor(el, segments, start, end) {
  const from = locate(segments, start, false), to = locate(segments, end, true)
  if (!from || !to) return null
  const range = el.ownerDocument.createRange()
  range.setStart(from.node, from.offset)
  range.setEnd(to.node, to.offset)
  return range
}

function fireInput(el, inputType, data) {
  try { el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType, data })) }
  catch { el.dispatchEvent(new Event('input', { bubbles: true, composed: true })) }
}

// Replace [start, end) with `replacement` through the path frameworks observe.
export function applyReplacement(el, start, end, replacement) {
  if (isValueField(el)) {
    el.focus()
    // insertText keeps the browser undo stack; setRangeText is the fallback.
    const before = el.value
    el.setSelectionRange(start, end)
    let done = false
    try { done = el.ownerDocument.execCommand('insertText', false, replacement) } catch { done = false }
    if (done && el.value === before.slice(0, start) + replacement + before.slice(end)) return true
    el.value = before
    el.setRangeText(replacement, start, end, 'end')
    fireInput(el, 'insertReplacementText', replacement)
    return true
  }
  const { segments } = readField(el)
  const range = rangeFor(el, segments, start, end)
  if (!range) return false
  const doc = el.ownerDocument
  const selection = doc.getSelection()
  el.focus()
  selection.removeAllRanges()
  selection.addRange(range)
  const before = readField(el).text
  let applied = false
  try { applied = doc.execCommand('insertText', false, replacement) } catch { applied = false }
  if (applied && readField(el).text !== before) return true
  // Fallback: direct DOM edit plus an input event.
  const fresh = rangeFor(el, readField(el).segments, start, end)
  if (!fresh) return false
  fresh.deleteContents()
  fresh.insertNode(doc.createTextNode(replacement))
  el.normalize()
  fireInput(el, 'insertReplacementText', replacement)
  return true
}
