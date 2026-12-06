import { CARD_CSS, COLORS } from './ui-styles.js'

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
export function createCard(doc, mode = 'closed') {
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

  let anchor = null
  const place = rect => {
    const view = doc.defaultView
    const width = 288, height = card.offsetHeight || 140
    const left = Math.max(8, Math.min(rect.left, view.innerWidth - width - 8))
    const below = rect.bottom + 8
    const top = below + height > view.innerHeight - 8 ? Math.max(8, rect.top - height - 8) : below
    card.style.left = `${left}px`
    card.style.top = `${top}px`
  }
  const open = (rect, build) => {
    card.replaceChildren()
    build(card)
    card.hidden = false
    anchor = rect
    place(rect)
  }

  return {
    get isOpen() { return !card.hidden },
    contains(x, y) {
      if (card.hidden) return false
      const r = card.getBoundingClientRect()
      const near = anchor && x >= anchor.left - 4 && x <= anchor.right + 4 && y >= anchor.top - 4 && y <= anchor.bottom + 10
      return near || (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 10 && y <= r.bottom + 4)
    },
    hide() { card.hidden = true; anchor = null },
    showIssue({ issue, rect, onFix, onDismiss, onDictionary }) {
      open(rect, node => {
        const kind = el(doc, 'div', 'kind', `${LABELS[issue.type] || 'Suggestion'}${issue.source === 'local' ? ' · offline check' : ''}`)
        kind.style.color = COLORS[issue.type] || COLORS.grammar
        const change = el(doc, 'div', 'change')
        change.append(el(doc, 'span', 'del', issue.original), doc.createTextNode(' → '), el(doc, 'span', 'ins', issue.suggestion || '(remove)'))
        const row = el(doc, 'div', 'row')
        row.append(action(doc, 'Fix', onFix, true), action(doc, 'Dismiss', onDismiss))
        if (issue.type === 'spelling') row.append(action(doc, 'Add to dictionary', onDictionary))
        node.append(kind, change, el(doc, 'div', 'why', issue.reason || 'Suggested correction'), row)
      })
    },
    showPanel({ rect, title, detail, note, actions }) {
      open(rect, node => {
        node.append(el(doc, 'div', 'title', title), el(doc, 'div', 'why', detail))
        const row = el(doc, 'div', 'row')
        for (const item of actions) row.append(action(doc, item.label, item.run, item.primary))
        node.append(row)
        if (note) node.append(el(doc, 'div', 'note', note))
      })
    },
  }
}
