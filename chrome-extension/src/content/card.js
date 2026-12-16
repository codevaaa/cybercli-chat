import { CARD_CSS } from './ui-styles.js'
import { draftDiff } from '../lib/review.js'

const LABELS = { spelling: 'Spelling', grammar: 'Grammar', punctuation: 'Punctuation', clarity: 'Clarity' }

function el(doc, tag, className, text) {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function action(doc, label, handler, primary = false) {
  const button = el(doc, 'button', primary ? 'act primary' : 'act', label)
  button.type = 'button'
  button.addEventListener('mousedown', event => event.preventDefault())
  button.addEventListener('click', event => { event.preventDefault(); handler() })
  return button
}

// One card per frame. It shows either a suggestion for one issue or the
// per-field panel opened from the badge. All content is set with textContent.
export function createCard(doc, mode = 'closed', theme = () => 'system') {
  const host = doc.createElement('codeva-card-ui')
  host.setAttribute('data-codeva-card', '')
  const root = host.attachShadow({ mode })
  const style = el(doc, 'style')
  style.textContent = CARD_CSS
  const card = el(doc, 'div', 'card')
  card.hidden = true
  card.setAttribute('role', 'dialog')
  root.append(style, card)
  doc.documentElement.appendChild(host)

  let anchor = null, pinned = false, keyboard = false, ticket = 0, owner = null
  const hide = (restoreFocus = true) => {
    const target = owner
    const restore = restoreFocus && doc.activeElement === host
    ticket++
    pinned = keyboard = false
    anchor = owner = null
    card.hidden = true
    card.replaceChildren()
    if (restore && target?.isConnected) target.focus({ preventScroll: true })
  }
  card.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') { event.preventDefault(); hide(); return }
    if (event.key === 'Tab' || ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      const controls = [...card.querySelectorAll('button:enabled')]
      const step = event.shiftKey || ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1
      controls[(controls.indexOf(root.activeElement) + step + controls.length) % controls.length]?.focus()
    }
  })
  const place = rect => {
    const view = doc.defaultView
    const width = card.offsetWidth, height = card.offsetHeight || 140
    const inline = rect.width > width ? rect.right - width - 8 : rect.left
    const left = Math.max(8, Math.min(inline, view.innerWidth - width - 8))
    const below = rect.bottom + 8
    // When neither edge fits around a tall editor, leave its opening lines visible.
    const above = rect.top - height - 8
    const fitsAbove = above >= 8 || (rect.height < height && rect.top > view.innerHeight - rect.bottom)
    const preferred = below + height > view.innerHeight - 8 && fitsAbove ? above : below
    const top = Math.max(8, Math.min(preferred, view.innerHeight - height - 8))
    card.style.left = `${left}px`
    card.style.top = `${top}px`
  }
  const open = (rect, title, build) => {
    ticket++
    host.dataset.theme = theme()
    card.setAttribute('aria-label', title)
    card.replaceChildren()
    const close = action(doc, '×', () => hide())
    close.className = 'close'
    close.setAttribute('aria-label', 'Close writing review')
    build(card)
    card.append(close)
    if (!keyboard) card.querySelectorAll('button').forEach(button => { button.tabIndex = -1 })
    card.hidden = false
    card.scrollTop = 0
    anchor = rect
    place(rect)
    if (keyboard) (card.querySelector('.primary') || card.querySelector('button:enabled'))?.focus({ preventScroll: true })
  }

  return {
    get isOpen() { return !card.hidden },
    get pinned() { return pinned },
    get ticket() { return ticket },
    owns(node) { return node === host },
    pin(field, focus) { pinned = true; keyboard = focus; owner = field },
    contains(x, y) {
      if (card.hidden) return false
      const r = card.getBoundingClientRect()
      const near = anchor && x >= anchor.left - 4 && x <= anchor.right + 4 && y >= anchor.top - 4 && y <= anchor.bottom + 10
      return near || (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 10 && y <= r.bottom + 4)
    },
    hide,
    showIssue({ issue, rect, onFix, onDismiss, onDictionary, onNext, onPrevious, progress, context }) {
      const label = LABELS[issue.type] || 'Suggestion'
      open(rect, label, node => {
        const kind = el(doc, 'div', 'kind', `${label}${issue.source === 'local' ? ' · offline check' : ''}`)
        kind.dataset.kind = issue.type
        if (progress) kind.append(doc.createTextNode(` · ${progress}`))
        const change = el(doc, 'div', 'change')
        change.append(el(doc, 'del', '', issue.original), doc.createTextNode(' → '), el(doc, 'ins', '', issue.suggestion || '(remove)'))
        node.append(kind)
        if (context) {
          const excerpt = el(doc, 'div', 'context')
          excerpt.append(context.before, el(doc, 'mark', '', issue.original), context.after)
          node.append(excerpt)
        }
        const row = el(doc, 'div', 'row')
        row.append(action(doc, 'Fix', onFix, true), action(doc, 'Dismiss', onDismiss))
        if (onPrevious) row.append(action(doc, 'Previous', onPrevious))
        if (onNext) row.append(action(doc, 'Next', onNext))
        node.append(change, el(doc, 'div', 'why', issue.reason || 'Suggested correction'), row)
        if (issue.type === 'spelling' && onDictionary) {
          const learn = action(doc, 'Add to dictionary', onDictionary)
          learn.className = 'link'
          node.append(learn)
        }
      })
    },
    showPanel({ rect, title, detail, note, actions, stats, revision }) {
      open(rect, title, node => {
        node.append(el(doc, 'div', 'kind', 'Codic  /  Writing'), el(doc, 'div', 'title', title))
        if (stats) node.append(el(doc, 'div', 'stats', stats))
        if (detail) node.append(el(doc, 'div', 'why', detail))
        if (revision) {
          const diff = el(doc, 'div', 'diff')
          for (const part of draftDiff(revision.selected, revision.replacement)) diff.append(el(doc, part.tag, '', part.text))
          const clean = el(doc, 'div', 'diff', revision.replacement)
          clean.hidden = true
          const toggle = action(doc, 'Read final text', () => {
            diff.hidden = !diff.hidden
            clean.hidden = !clean.hidden
            toggle.textContent = clean.hidden ? 'Read final text' : 'Show changes'
            place(rect)
          })
          toggle.className = 'link preview-toggle'
          node.append(diff, clean, toggle)
        }
        const row = el(doc, 'div', 'row')
        for (const item of actions) {
          const button = action(doc, item.label, item.run, item.primary)
          if (item.subtle) button.className = 'link'
          row.append(button)
        }
        node.append(row)
        if (note) node.append(el(doc, 'div', 'note', note))
      })
    },
  }
}
