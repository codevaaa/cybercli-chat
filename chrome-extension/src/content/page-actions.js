import { deepActiveElement, isCheckable, isValueField, isSensitiveField } from './field-dom.js'

const OMIT = 'script,style,noscript,template,iframe,svg,canvas,form,input,textarea,select,option,[contenteditable],[role=textbox],codeva-card-ui,codeva-field-ui,[class^="cv-"]'
const HIDDEN = '[hidden],[inert],[aria-hidden="true"],[data-private],[data-sensitive],[data-codic-ignore]'
const MAX_MATCHES = 100
const HIGHLIGHT = 'codic-page-evidence'

function visible(element) {
  if (!element || element.closest(HIDDEN)) return false
  if (element.checkVisibility && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
  const style = getComputedStyle(element)
  if (style.visibility !== 'visible' || style.opacity === '0' || parseFloat(style.fontSize) === 0) return false
  for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
    const css = getComputedStyle(ancestor)
    if (css.clipPath !== 'none' || css.clip !== 'auto' || css.contentVisibility === 'hidden') return false
    if (/hidden|clip/.test(css.overflow) && (ancestor.clientHeight <= 1 || ancestor.clientWidth <= 1)) return false
  }
  return true
}

// Only traverse rendered text nodes. Never read an input during page capture or find.
function renderedText(root, limit, selection = null) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const parts = []
  let text = '', visited = 0
  for (let node = walker.nextNode(); node && visited++ < 12000 && text.length < limit; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!parent || parent.closest(OMIT) || !visible(parent)) continue
    if (selection && !selection.intersectsNode(node)) continue
    const from = selection?.startContainer === node ? selection.startOffset : 0
    const to = selection?.endContainer === node ? selection.endOffset : node.length
    if (from >= to) continue
    const range = document.createRange()
    range.setStart(node, from); range.setEnd(node, to)
    const rect = range.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0 || rect.right + scrollX <= 0 || rect.bottom + scrollY <= 0) continue
    const chunk = node.data.slice(from, Math.min(to, from + limit - text.length))
    if (text && /\S$/.test(text) && /^\S/.test(chunk) && getComputedStyle(parent).display !== 'inline') text += '\n'
    parts.push({ node, from, offset: text.length, length: chunk.length })
    text += chunk
  }
  return { text: text.slice(0, limit), parts, limited: visited >= 12000 || text.length >= limit }
}

export function matchSpans(text, phrase) {
  const words = typeof phrase === 'string' ? phrase.trim().split(/\s+/) : []
  if (!words[0] || phrase.length > 250) throw new Error('Enter a phrase of up to 250 characters.')
  const pattern = words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')
  const matches = []
  for (const match of text.matchAll(new RegExp(pattern, 'giu'))) {
    matches.push({ start: match.index, end: match.index + match[0].length })
    if (matches.length === MAX_MATCHES) break
  }
  return matches
}

function findOnPage(phrase, index) {
  if (!globalThis.CSS?.highlights || !globalThis.Highlight) throw new Error('This browser cannot highlight matches. Use Ctrl+F.')
  CSS.highlights.delete(HIGHLIGHT)
  const { text, parts, limited } = renderedText(document.body, 200000)
  const spans = matchSpans(text, phrase)
  if (!spans.length) return { count: 0, limited }
  const current = ((Number.isSafeInteger(index) ? index : 0) % spans.length + spans.length) % spans.length
  const { start, end } = spans[current]
  const first = parts.find(part => part.offset + part.length > start)
  const last = parts.find(part => part.offset + part.length >= end)
  const range = document.createRange()
  range.setStart(first.node, first.from + start - first.offset)
  range.setEnd(last.node, last.from + end - last.offset)
  CSS.highlights.set(HIGHLIGHT, new Highlight(range))
  first.node.parentElement.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  const rect = range.getBoundingClientRect()
  if (rect.top < 0 || rect.bottom > innerHeight) window.scrollBy({ top: rect.top - innerHeight / 2, behavior: 'instant' })
  return { count: spans.length, current, limited: limited || spans.length === MAX_MATCHES }
}

function writingField() {
  const field = deepActiveElement()
  if (!isValueField(field) || !isCheckable(field) || !visible(field)) return null
  if (field.getRootNode() !== document || field.closest(HIDDEN)) return null
  if (field.matches(':disabled') || field.closest('form')?.querySelector('input[type=password]')) return null
  const label = Array.from(field.labels || []).map(item => item.innerText || '').join(' ')
  const autocomplete = field.getAttribute('autocomplete') || ''
  if (isSensitiveField({ label }) || !['', 'off', 'on'].includes(autocomplete)) return null
  const hints = [field.id, field.name, field.placeholder, field.getAttribute('aria-label'), label].join(' ')
  if (/routing.?number|bank.?account|social.?security|recovery|security.?code|verification|billing|payment|medical|health|e.?mail|phone|address|username|birth.?date/i.test(hints)) return null
  const rect = field.getBoundingClientRect()
  if (rect.top >= innerHeight || rect.bottom <= 0 || rect.left >= innerWidth || rect.right <= 0) return null
  return field
}

export function insertText(value, start, end, text, maxLength, singleLine) {
  if (typeof text !== 'string' || !text.trim() || text.length > 6000 || text.includes('\0')) {
    throw new Error('Insert between 1 and 6,000 characters.')
  }
  if (singleLine && /[\r\n]/.test(text)) throw new Error('Choose a multi-line field for this text.')
  const next = value.slice(0, start) + text + value.slice(end)
  if (maxLength >= 0 && next.length > maxLength) throw new Error('This text exceeds the field’s limit.')
  return next
}

// A one-use preview belongs to this tab's current document, field, value and selection.
// Existing field values never leave the isolated content script.
export function installPageActions(paused) {
  let preview, timer
  function clearPreview() { clearTimeout(timer); preview = null }
  function prepare() {
    clearPreview()
    const field = writingField()
    if (!field) throw new Error('Focus a visible, non-sensitive plain text field on the page first.')
    const start = field.selectionStart, end = field.selectionEnd
    const id = crypto.randomUUID()
    preview = { id, field, value: field.value, start, end, url: location.href, expires: Date.now() + 60000 }
    timer = setTimeout(clearPreview, 60000)
    return { id, host: location.host, selected: end - start, singleLine: field instanceof HTMLInputElement }
  }
  function insert({ id, text }) {
    const snapshot = preview
    clearPreview()
    const field = writingField()
    if (!snapshot || !field || id !== snapshot.id || location.href !== snapshot.url || snapshot.expires < Date.now()
      || snapshot.field !== field || snapshot.value !== field.value || snapshot.start !== field.selectionStart || snapshot.end !== field.selectionEnd) {
      throw new Error('The page, field or selection changed. Preview again.')
    }
    const input = field instanceof HTMLInputElement
    const next = insertText(snapshot.value, snapshot.start, snapshot.end, text, field.maxLength, input)
    const prototype = input ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, next)
    field.setSelectionRange(snapshot.start + text.length, snapshot.start + text.length)
    field.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: text }))
    if (field.value !== next) throw new Error('The site changed the inserted text. Check the field before continuing.')
    return { ok: true }
  }
  function clear() { clearPreview(); globalThis.CSS?.highlights?.delete(HIGHLIGHT) }
  window.addEventListener('pagehide', clear)
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear() })
  document.addEventListener('input', clearPreview, true)
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false
    try {
      if (message.type === 'CLEAR_PAGE_ACTION') { clear(); reply({ ok: true }); return false }
      if (!['GET_PAGE_CONTENT', 'GET_SELECTION', 'FIND_PAGE_EVIDENCE', 'PREVIEW_FIELD', 'INSERT_FIELD'].includes(message.type)) return false
      if (document.hidden || !/^https?:$/.test(location.protocol)) throw new Error('Open a regular website in the active tab first.')
      if (message.expectedUrl && message.expectedUrl !== location.href) throw new Error('That tab changed. Refresh the list and choose it again.')
      if (message.type === 'GET_PAGE_CONTENT') {
        const main = document.querySelector('main,article,[role="main"]')
        const root = main && visible(main) ? main : document.body
        const content = renderedText(root, 15000).text.trim()
        reply({ content, title: document.title, url: location.href })
      } else if (message.type === 'GET_SELECTION') {
        const field = writingField(), selection = window.getSelection()
        const text = field ? field.value.slice(field.selectionStart, field.selectionEnd).slice(0, 15000)
          : selection?.rangeCount && !selection.isCollapsed ? renderedText(document.body, 15000, selection.getRangeAt(0)).text.trim() : ''
        reply({ text, title: document.title, url: location.href })
      } else {
        if (paused()) throw new Error('Page actions are paused for this website in Settings.')
        if (message.type === 'FIND_PAGE_EVIDENCE') reply(findOnPage(message.phrase, message.index))
        if (message.type === 'PREVIEW_FIELD') reply(prepare())
        if (message.type === 'INSERT_FIELD') reply(insert(message))
      }
    } catch (error) { reply({ error: error.message }) }
    return false
  })
}
