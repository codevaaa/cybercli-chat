import { readField, applyReplacement, isCheckable, isValueField } from './field-dom.js'
import { FieldOverlay } from './overlay.js'
import { localCheck } from './local-engine.js'
import { mergeIssues, describeFailure, classifyFailure } from './checker.js'
import { createHistory, inlineRevision, issueKey, scopeFor, styles } from './inline-review.js'
import { analyzeDraft } from '../lib/insights.js'

const DEBOUNCE_MS = 700
const MAX_PASSES = 6

// State for one editable element: its text, issues, overlay and badge.
export class FieldSession {
  constructor(field, ctx) {
    this.field = field
    this.ctx = ctx
    this.overlay = new FieldOverlay(field, { mode: ctx.mode, onBadge: rect => this.openPanel(rect) })
    this.ignored = new Set()
    this.history = createHistory()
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
    this.invalidate()
    clearTimeout(this.hideTimer)
    this.hideTimer = setTimeout(() => { if (!this.focused && !this.ctx.cardOpen()) this.overlay.setVisible(false) }, 250)
  }

  invalidate() {
    this.seq++
    this.pending?.abort()
    clearTimeout(this.timer)
    this.requestId = null
    this.status = 'idle'
    this.failure = null
  }

  input() {
    if (!this.editing) { this.history.clear(); this.ignored.clear() }
    if (this.composing) return
    this.invalidate()
    this.refresh()
    this.schedule(DEBOUNCE_MS)
  }

  setComposing(value) {
    this.composing = value
    if (value) this.invalidate()
    if (!value) this.input()
  }

  schedule(delay) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.run(), delay)
  }

  // Immediate pass: cached AI results for unchanged sentences plus local rules.
  refresh() {
    if (!isCheckable(this.field)) { this.overlay.setVisible(false); this.history.clear(); return }
    const { text, segments } = readField(this.field)
    this.text = text
    this.segments = segments
    const ai = this.cachedAi(text)
    const local = localCheck(text, this.dictionary)
    const dictionary = new Set(this.dictionary.map(word => word.normalize('NFKC').toLocaleLowerCase()))
    this.issues = mergeIssues(ai, local).filter(issue => !this.ignored.has(issueKey(issue)) &&
      (issue.type !== 'spelling' || !dictionary.has(issue.original.normalize('NFKC').toLocaleLowerCase())))
    this.paint()
  }

  cachedAi(text) {
    if (!this.ctx.checker.peek) return []
    return this.ctx.checker.peek(text, { goals: this.goals, dictionary: this.dictionary })
  }

  async run() {
    if (!this.focused || this.composing || !isCheckable(this.field)) return
    this.pending?.abort()
    this.pending = new AbortController()
    const seq = ++this.seq
    const { text } = readField(this.field)
    if (text.trim().length < 2) { this.status = 'idle'; this.failure = null; this.refresh(); return }
    // First-run consent gate: no field text is sent until consent is stored.
    if (!this.ctx.hasConsent()) { this.status = 'consent'; this.failure = null; this.refresh(); return }
    const signedIn = await this.ctx.isSignedIn()
    const valid = () => seq === this.seq && this.ctx.hasConsent() && isCheckable(this.field) && readField(this.field).text === text
    if (!valid()) return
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
    const options = { goals: this.goals, dictionary: this.dictionary, signal: this.pending.signal, valid }
    let result
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      result = await this.ctx.checker.check(text, options)
      if (!valid()) return
      if (result.failure || !result.more) break
    }
    if (result.failure) {
      this.failure = result.failure
      if (result.failure.kind === 'signed-out') this.ctx.invalidateAuth()
      this.status = result.failure.kind === 'signed-out' ? 'signed-out' : result.failure.kind === 'offline' ? 'offline' : 'unavailable'
    } else if (!result.complete) {
      this.status = 'unavailable'
      this.failure = { kind: 'partial', message: 'Some sentences were too long or the check limit was reached. Shorten this field for a full check.' }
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
    else if (this.status === 'idle' && count) { state = 'local'; label = `${count} local suggestion${count === 1 ? '' : 's'}` }
    else if (this.status === 'idle' && !count) { state = 'idle'; label = '' }
    else if (count) { state = 'issues'; label = `${count} suggestion${count === 1 ? '' : 's'}` }
    else { state = 'clean'; label = 'No suggestions' }
    const settings = this.ctx.settings()
    this.overlay.setState(state, count, label, settings.floatingIcon !== false)
    this.overlay.render(settings.inlineUnderlines === false ? [] : this.issues, this.text, this.segments)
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

  openPanel(rect, keyboard = false) {
    if (!isCheckable(this.field)) return
    this.refresh()
    const card = this.ctx.card
    card.pin(this.field, keyboard)
    const consent = this.ctx.hasConsent()
    const failure = this.failure
    const actions = []
    const count = this.issues.length
    let title = this.status === 'checking' ? 'Checking this field' : count ? `${count} suggestion${count === 1 ? '' : 's'}` : 'No suggestions'
    let detail = ''
    if (!consent) {
      title = 'Turn on writing checks'
      detail = 'Local suggestions stay on this device. Turn on AI checks to send text from supported fields to Codic and its providers as you type on unpaused sites.'
      actions.push({ label: 'Turn on checking', primary: true, run: () => { card.hide(); this.ctx.grantConsent().catch(() => this.schedule(0)) } })
    } else if (failure?.kind === 'signed-out') {
      title = 'Signed out'
      detail = failure.message
      actions.push({ label: 'Sign in', primary: true, run: () => { this.ctx.signIn(); card.hide() } })
    } else if (failure) {
      title = failure.kind === 'timeout' ? 'AI check timed out' : 'AI check unavailable'
      detail = describeFailure(failure)
    }
    const analysis = this.text.length <= 12000 && analyzeDraft(this.text, this.goals)
    const measured = analysis?.measured
    const stats = measured ? [`${measured.words} word${measured.words === 1 ? '' : 's'}`,
      `${measured.sentences} sentence${measured.sentences === 1 ? '' : 's'}`, analysis.tone?.label].filter(Boolean).join(' · ') : ''
    if (!detail && analysis?.clarity) detail = `Try “${analysis.clarity.alternative}” instead of “${analysis.clarity.phrase}” for a shorter sentence.`
    if (count) {
      actions.push({ label: 'Review suggestions', primary: !actions.length, run: () => this.review(rect) })
      actions.push({ label: 'Fix all', run: () => { this.fixAll(); card.hide() } })
    }
    if (consent && this.signedIn && isValueField(this.field) && this.text.trim().length > 1) {
      const scope = scopeFor(this.field)
      actions.push({ label: scope.selected ? 'Rewrite selection' : 'Rewrite field', primary: !actions.length,
        run: () => this.chooseRewrite(rect, scope) })
    }
    for (const redo of [false, true]) {
      if (this.history.available(this.text, redo)) {
        actions.push({ label: redo ? 'Redo' : 'Undo', run: () => {
          card.hide()
          if (isCheckable(this.field)) this.history.restore(this.field.value, redo, value => this.replace(0, this.field.value.length, value))
        } })
      }
    }
    if (this.ignored.size) actions.push({ label: 'Restore dismissed', run: () => {
      this.ignored.clear()
      this.openPanel(rect, keyboard)
    } })
    if (consent) actions.push({ label: 'Check again', subtle: true, run: () => {
      card.hide(); this.ctx.invalidateAuth(); this.ctx.checker.clear(); this.invalidate(); this.schedule(0)
    } })
    actions.push({ label: 'Pause on this site', subtle: true, run: () => { card.hide(); this.ctx.pauseSite() } })
    const note = failure && this.requestId ? `Request ID ${this.requestId}` : keyboard
      ? 'Tab or arrows to move · Enter to choose · Esc to close' : 'Alt+Shift+W to review with the keyboard'
    card.showPanel({ rect, title, detail, stats, actions, note })
  }

  chooseRewrite(rect, scope) {
    const before = this.text
    const card = this.ctx.card
    const cancel = { label: 'Cancel', run: () => card.hide(), subtle: true }
    const actions = scope.valid ? styles.map(([mode, label]) => ({ label, run: () => preview(mode, label) })) : []
    const valid = () => this.focused && this.ctx.hasConsent() && isCheckable(this.field) && this.field.value === before
    const apply = revision => {
      card.hide()
      if (!valid()) return
      if (this.replace(scope.start, scope.end, revision.replacement)) this.history.record(before, revision.rewritten)
    }
    const preview = async (mode, label) => {
      if (!valid()) { card.hide(); return }
      card.showPanel({ rect, title: 'Preparing your rewrite…', actions: [cancel] })
      const ticket = card.ticket
      const response = await this.ctx.rewrite({ text: scope.text, mode, goals: this.goals, dictionary: this.dictionary })
      if (ticket !== card.ticket) return
      if (!valid()) { card.hide(); return }
      try {
        if (response?.status !== 200) throw new Error(describeFailure(classifyFailure(response)))
        const revision = inlineRevision(this.field, scope, mode, JSON.parse(response.body))
        if (revision.replacement === scope.text) {
          card.showPanel({ rect, title: 'No changes suggested', actions: [cancel] })
          return
        }
        card.showPanel({ rect, title: `${label} · Review changes`, revision,
          actions: [{ label: 'Apply rewrite', primary: true, run: () => apply(revision) },
            { label: 'Change style', run: () => this.chooseRewrite(rect, scope) }, cancel] })
      } catch (error) {
        card.showPanel({ rect, title: 'Your draft is unchanged',
          detail: error instanceof SyntaxError ? 'Could not read the response. Please try again.' : error.message, actions: [cancel] })
      }
    }
    card.showPanel({ rect, title: scope.selected ? 'Rewrite selection' : 'Rewrite field',
      detail: scope.valid ? `Choose a style to send ${scope.text.length} characters with your writing preferences to Codic. Review the changes before applying.` :
        'Select a passage of 2 to 6,000 characters and try again.', actions: [...actions, cancel] })
  }

  review(rect, index = 0) {
    const issue = this.issues[index]
    if (!issue) { this.ctx.card.hide(); return }
    const total = this.issues.length
    const context = {
      before: (issue.start > 45 ? '…' : '') + this.text.slice(Math.max(0, issue.start - 45), issue.start),
      after: this.text.slice(issue.end, issue.end + 45) + (issue.end + 45 < this.text.length ? '…' : ''),
    }
    this.ctx.card.showIssue({
      issue, rect, context, progress: `${index + 1} of ${total}`,
      onPrevious: total > 1 ? () => this.review(rect, (index + total - 1) % total) : null,
      onNext: total > 1 ? () => this.review(rect, (index + 1) % total) : null,
      onFix: () => { this.ctx.card.hide(); this.fix(issue) },
      onDismiss: () => { this.ignored.add(issueKey(issue)); this.refresh(); this.review(rect, index % (this.issues.length || 1)) },
      onDictionary: () => { this.ctx.addToDictionary(issue.original); this.ctx.card.hide() },
    })
  }

  replace(start, end, replacement) {
    if (isValueField(this.field)) {
      const { maxLength, value } = this.field
      if (maxLength >= 0 && value.length - (end - start) + replacement.length > maxLength) return false
      if (this.field.tagName === 'INPUT' && /[\r\n]/.test(replacement)) return false
    }
    this.editing = true
    try { return applyReplacement(this.field, start, end, replacement) }
    finally { this.editing = false }
  }

  fix(issue) {
    if (!isCheckable(this.field)) return false
    const { text } = readField(this.field)
    if (text !== this.text || text.slice(issue.start, issue.end) !== issue.original) { this.refresh(); return false }
    const ok = this.replace(issue.start, issue.end, issue.suggestion)
    if (ok && isValueField(this.field)) this.history.record(text, this.field.value)
    return ok
  }

  // One plain-text change keeps Fix all undoable in one step.
  fixAll() {
    const before = this.text
    if (!isCheckable(this.field) || readField(this.field).text !== before) { this.refresh(); return }
    const issues = [...this.issues].sort((a, b) => b.start - a.start)
    if (isValueField(this.field)) {
      let after = before
      for (const issue of issues) {
        if (after.slice(issue.start, issue.end) !== issue.original) return
        after = after.slice(0, issue.start) + issue.suggestion + after.slice(issue.end)
      }
      if (this.replace(0, before.length, after)) this.history.record(before, this.field.value)
    } else {
      for (const issue of issues) if (!this.fix(issue)) break
    }
    this.refresh()
  }

  destroy() {
    this.invalidate()
    clearTimeout(this.hideTimer)
    this.seq++
    this.overlay.destroy()
  }
}
