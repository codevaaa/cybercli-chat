import { isValueField, rangeFor } from './field-dom.js'
import { OVERLAY_CSS, COLORS } from './ui-styles.js'

const MIRROR_PROPS = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch', 'letterSpacing', 'wordSpacing', 'textTransform',
  'textIndent', 'tabSize', 'lineHeight', 'textAlign', 'direction', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']
const GLYPH = { issues: n => String(n > 99 ? '99+' : n), clean: () => '✓', checking: () => '…', offline: () => '–', 'signed-out': () => '→', unavailable: () => '!', paused: () => '‖', consent: () => '?' }
GLYPH.local = GLYPH.issues

/**
 * Draws underlines and the per-field badge for one field. Value fields (textarea,
 * input) are measured with a hidden mirror element that copies the field's text
 * metrics. contenteditable fields are measured with DOM ranges.
 */
export class FieldOverlay {
  constructor(field, { mode = 'closed', onBadge }) {
    this.field = field
    this.doc = field.ownerDocument
    this.host = this.doc.createElement('codeva-field-ui')
    this.host.setAttribute('data-codeva-overlay', '')
    const root = this.host.attachShadow({ mode })
    this.root = root
    const style = this.doc.createElement('style')
    style.textContent = OVERLAY_CSS
    this.clip = this.doc.createElement('div')
    this.clip.className = 'clip'
    this.badge = this.doc.createElement('button')
    this.badge.className = 'badge'
    this.badge.type = 'button'
    this.badge.tabIndex = -1
    this.badge.setAttribute('aria-keyshortcuts', 'Alt+Shift+W')
    this.badge.addEventListener('mousedown', event => event.preventDefault())
    this.badge.addEventListener('click', event => { event.preventDefault(); onBadge?.(this.badge.getBoundingClientRect()) })
    root.append(style, this.clip, this.badge)
    this.mirror = null
    this.items = []
    this.state = { state: 'idle', count: 0, label: '' }
    this.visible = true
    this.args = { issues: [], text: '', segments: null }
    this.doc.documentElement.appendChild(this.host)
    this.setState('idle', 0, '')
  }

  setState(state, count, label, showBadge = true) {
    this.state = { state, count, label }
    this.badge.dataset.state = state
    this.badge.textContent = (GLYPH[state] || (() => ''))(count)
    this.badge.setAttribute('aria-label', label)
    this.badge.title = label ? `${label} · Alt+Shift+W to review` : ''
    this.host.dataset.state = state
    this.host.dataset.issues = String(count)
    this.badge.hidden = !showBadge || !GLYPH[state]
  }

  setVisible(visible) {
    this.visible = visible
    this.host.style.display = visible ? '' : 'none'
  }

  // Compute viewport rectangles for each issue and draw the underlines.
  render(issues = this.args.issues, text = this.args.text, segments = this.args.segments) {
    this.args = { issues, text, segments }
    const field = this.field
    if (!field.isConnected) return this.destroy()
    const box = field.getBoundingClientRect()
    const cs = this.doc.defaultView.getComputedStyle(field)
    const border = { left: parseFloat(cs.borderLeftWidth) || 0, top: parseFloat(cs.borderTopWidth) || 0 }
    const value = isValueField(field)
    const clip = value
      ? { left: box.left + border.left, top: box.top + border.top, width: field.clientWidth, height: field.clientHeight }
      : { left: box.left, top: box.top, width: box.width, height: box.height }
    Object.assign(this.clip.style, { left: `${clip.left}px`, top: `${clip.top}px`, width: `${clip.width}px`, height: `${clip.height}px` })
    const measure = value && issues.length ? this.valueMeasurer(text, cs, border, clip) : null
    this.items = []
    const fragment = this.doc.createDocumentFragment()
    for (const issue of issues) {
      let rects = []
      if (value) rects = measure(issue)
      else {
        const range = rangeFor(field, segments, issue.start, issue.end)
        rects = range ? [...range.getClientRects()].map(r => ({ x: r.left, y: r.top, w: r.width, h: r.height })) : []
      }
      this.items.push({ issue, rects })
      for (const r of rects) {
        const line = this.doc.createElement('div')
        line.className = 'u'
        line.dataset.type = issue.type
        Object.assign(line.style, { left: `${r.x - clip.left}px`, top: `${r.y + r.h - 2 - clip.top}px`, width: `${r.w}px`, background: COLORS[issue.type] || COLORS.grammar })
        fragment.appendChild(line)
      }
    }
    this.clip.replaceChildren(fragment)
    this.host.dataset.rects = String(this.items.reduce((sum, item) => sum + item.rects.length, 0))
    const view = this.doc.defaultView
    const left = Math.max(4, Math.min(box.right - 28, view.innerWidth - 26)), top = Math.max(4, Math.min(box.bottom - 28, view.innerHeight - 26))
    this.badge.style.left = `${left}px`
    this.badge.style.top = `${top}px`
    this.badge.style.display = box.bottom < 0 || box.top > view.innerHeight ? 'none' : ''
  }

  valueMeasurer(text, cs, border, clip) {
    const field = this.field, doc = this.doc
    if (!this.mirror) {
      this.mirror = doc.createElement('div')
      // The default shadow root is closed. host.shadowRoot is deliberately null.
      this.root.appendChild(this.mirror)
    }
    const mirror = this.mirror, multiline = field instanceof HTMLTextAreaElement
    for (const prop of MIRROR_PROPS) mirror.style[prop] = cs[prop]
    const scrollbar = Math.max(0, field.offsetWidth - field.clientWidth - border.left - (parseFloat(cs.borderRightWidth) || 0))
    Object.assign(mirror.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden', pointerEvents: 'none', boxSizing: 'border-box',
      width: `${field.offsetWidth}px`, height: multiline ? `${field.offsetHeight}px` : 'auto', overflow: 'hidden',
      borderStyle: 'solid', borderColor: 'transparent', borderWidth: `${border.top}px ${parseFloat(cs.borderRightWidth) || 0}px ${parseFloat(cs.borderBottomWidth) || 0}px ${border.left}px`,
      whiteSpace: multiline ? 'pre-wrap' : 'pre', overflowWrap: multiline ? 'break-word' : 'normal' })
    mirror.style.paddingRight = `${(parseFloat(cs.paddingRight) || 0) + scrollbar}px`
    mirror.textContent = text + '\u200b'
    const node = mirror.firstChild
    const origin = mirror.getBoundingClientRect()
    let dy = 0
    if (!multiline) {
      const inner = mirror.scrollHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - border.top - (parseFloat(cs.borderBottomWidth) || 0)
      dy = Math.max(0, (field.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - inner) / 2)
    }
    const range = doc.createRange()
    return issue => {
      if (issue.end > text.length) return []
      range.setStart(node, issue.start)
      range.setEnd(node, issue.end)
      return [...range.getClientRects()].map(r => ({
        x: clip.left + (r.left - origin.left - border.left) - field.scrollLeft, y: clip.top + (r.top - origin.top - border.top) - field.scrollTop + dy, w: r.width, h: r.height }))
    }
  }

  // The issue whose underline contains the viewport point, if any.
  hitTest(x, y) {
    for (const item of this.items) {
      if (item.rects.some(r => x >= r.x - 1 && x <= r.x + r.w + 1 && y >= r.y - 2 && y <= r.y + r.h + 3)) {
        const clip = this.clip.getBoundingClientRect()
        if (x >= clip.left && x <= clip.right && y >= clip.top && y <= clip.bottom) return item
      }
    }
    return null
  }

  destroy() { this.host.remove() }
}
