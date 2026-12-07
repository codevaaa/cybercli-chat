import { readField, applyReplacement } from './field-dom.js'
import { FieldOverlay } from './overlay.js'
import { localCheck } from './local-engine.js'
import { mergeIssues, describeFailure } from './checker.js'

const DEBOUNCE_MS = 700
const MAX_PASSES = 6
const issueKey = issue => `${issue.type}|${issue.original}|${issue.suggestion}`

// State for one editable element: its text, issues, overlay and badge.
export class FieldSession {
  constructor(field, ctx) {
    this.field = field
    this.ctx = ctx
    this.overlay = new FieldOverlay(field, { mode: ctx.mode, onBadge: rect => this.openPanel(rect) })
    this.ignored = new Set()
    this.issues = []
    this.failure = null
    this.signedIn = true
    this.composing = false
    this.seq = 0
    this.timer = null
    this.hideTimer = null
    this.focused = false
    this.status = 'idle'
    this.text = ''
  }

  get dictionary() { return this.ctx.settings().dictionary || [] }
  get goals() { return this.ctx.settings().goals || {} }

  focus() {
    clearTimeout(this.hideTimer)
    this.focused = true
    this.overlay.setVisible(true)
    this.refresh()
    this.schedule(0)
  }

  blur() {
    this.focused = false
    clearTimeout(this.hideTimer)
    this.hideTimer = setTimeout(() => { if (!this.focused && !this.ctx.cardOpen()) this.overlay.setVisible(false) }, 250)
  }

  input() {
    if (this.composing) return
    this.seq++
    this.refresh()
    this.schedule(DEBOUNCE_MS)
  }

  setComposing(value) {
    this.composing = value
    if (!value) this.input()
  }

  schedule(delay) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.run(), delay)
  }

  // Immediate pass: cached AI results for unchanged sentences plus local rules.
  refresh() {
    const { text, segments } = readField(this.field)
    this.text = text
    this.segments = segments
    const ai = this.cachedAi(text)
    const local = localCheck(text, this.dictionary)
    this.issues = mergeIssues(ai, local).filter(issue => !this.ignored.has(issueKey(issue)))
    this.paint()
  }

  cachedAi(text) {
    if (!this.ctx.checker.peek) return []
    return this.ctx.checker.peek(text, { goals: this.goals, dictionary: this.dictionary })
  }

  async run() {
    const seq = ++this.seq
    const { text } = readField(this.field)
    if (text.trim().length < 2) { this.status = 'idle'; this.failure = null; this.refresh(); return }
    // First-run consent gate: no field text is sent until consent is stored.
    if (!this.ctx.hasConsent()) { this.status = 'consent'; this.failure = null; this.refresh(); return }
    const signedIn = await this.ctx.isSignedIn()
    if (seq !== this.seq) return
    this.signedIn = signedIn
    if (!signedIn) {
      this.failure = { kind: 'signed-out', message: 'Sign in to Codic to turn on AI proofreading.' }
      this.status = 'signed-out'
      this.refresh()
      return
    }
    this.status = 'checking'
    this.failure = null
    this.paint()
    const options = { goals: this.goals, dictionary: this.dictionary }
    let result
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      result = await this.ctx.checker.check(text, options)
      if (seq !== this.seq) return
      if (result.failure || !result.more) break
    }
    if (result.failure) {
      this.failure = result.failure
      if (result.failure.kind === 'signed-out') this.ctx.invalidateAuth()
      this.status = result.failure.kind === 'signed-out' ? 'signed-out' : result.failure.kind === 'offline' ? 'offline' : 'unavailable'
    } else {
      this.status = 'done'
    }
    this.requestId = result.requestId
    this.refresh()
  }

  paint() {
    const count = this.issues.length
    let state, label
    if (this.status === 'consent') { state = 'consent'; label = `Text you edit is sent to Codic for checking.${count ? ` ${count} offline suggestion${count === 1 ? '' : 's'} shown.` : ''} Turn on checking to start.` }
    else if (this.status === 'signed-out') { state = 'signed-out'; label = `Offline check only${count ? `, ${count} suggestion${count === 1 ? '' : 's'}` : ''}. Sign in for AI proofreading.` }
    else if (this.status === 'offline') { state = 'offline'; label = 'Offline check only. Codic could not be reached.' }
    else if (this.status === 'unavailable') { state = 'unavailable'; label = this.failure ? describeFailure(this.failure) : 'AI proofreading is unavailable.' }
    else if (this.status === 'checking') { state = 'checking'; label = 'Checking…' }
    else if (this.status === 'idle' && !count) { state = 'idle'; label = '' }
    else if (count) { state = 'issues'; label = `${count} suggestion${count === 1 ? '' : 's'}` }
    else { state = 'clean'; label = 'No suggestions' }
    this.overlay.setState(state, count, label)
    this.overlay.render(this.issues, this.text, this.segments)
  }

  reposition() { if (this.overlay.visible) this.overlay.render() }

  hit(x, y) { return this.overlay.visible ? this.overlay.hitTest(x, y) : null }

  showIssue(item) {
    const rect = item.rects[0]
    this.ctx.card.showIssue({
      issue: item.issue,
      rect: { left: rect.x, right: rect.x + rect.w, top: rect.y, bottom: rect.y + rect.h },
      onFix: () => { this.fix(item.issue); this.ctx.card.hide() },
      onDismiss: () => { this.ignored.add(issueKey(item.issue)); this.refresh(); this.ctx.card.hide() },
      onDictionary: () => { this.ctx.addToDictionary(item.issue.original); this.ctx.card.hide() },
    })
  }

  openPanel(rect) {
    if (this.status === 'consent') {
      this.ctx.card.showPanel({ rect, title: 'Turn on writing checks',
        detail: 'Text you edit is sent to Codic for checking. Only the field you are editing is sent; password and payment fields are always skipped.', note: '',
        actions: [
          { label: 'Turn on checking', primary: true, run: () => { this.ctx.card.hide(); this.ctx.grantConsent(); this.seq++; this.schedule(0) } },
          { label: 'Pause on this site', run: () => { this.ctx.card.hide(); this.ctx.pauseSite() } },
        ] })
      return
    }
    const failure = this.failure
    const actions = []
    let title = this.status === 'checking' ? 'Checking this field' : this.issues.length ? `${this.issues.length} suggestion${this.issues.length === 1 ? '' : 's'}` : 'No suggestions'
    let detail = this.issues.length ? 'Hover an underline to review it, or fix everything at once.' : 'Nothing to fix in this field right now.'
    if (failure?.kind === 'signed-out') { title = 'Signed out'; detail = `${failure.message} Only the offline rules are running.`; actions.push({ label: 'Sign in', primary: true, run: () => { this.ctx.signIn(); this.ctx.card.hide() } }) }
    else if (failure) { title = failure.kind === 'timeout' ? 'AI check timed out' : 'AI check unavailable'; detail = `${describeFailure(failure)} Only the offline rules are running.` }
    if (this.issues.length) actions.push({ label: 'Fix all', primary: !failure, run: () => { this.fixAll(); this.ctx.card.hide() } })
    actions.push({ label: 'Check again', run: () => { this.ctx.card.hide(); this.ctx.invalidateAuth(); this.ctx.checker.clear(); this.seq++; this.schedule(0) } })
    actions.push({ label: 'Pause on this site', run: () => { this.ctx.card.hide(); this.ctx.pauseSite() } })
    this.ctx.card.showPanel({ rect, title, detail, note: this.requestId ? `Request id ${this.requestId}` : '', actions })
  }

  fix(issue) {
    const { text } = readField(this.field)
    if (text.slice(issue.start, issue.end) !== issue.original) { this.refresh(); return false }
    return applyReplacement(this.field, issue.start, issue.end, issue.suggestion)
  }

  // Apply from the end of the text so earlier offsets stay valid.
  fixAll() {
    for (const issue of [...this.issues].sort((a, b) => b.start - a.start)) this.fix(issue)
    this.refresh()
  }

  destroy() {
    clearTimeout(this.timer)
    clearTimeout(this.hideTimer)
    this.seq++
    this.overlay.destroy()
  }
}
