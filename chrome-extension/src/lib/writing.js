import { localCheck } from '../content/local-engine.js'
import { analyzeDraft } from './insights.js'

globalThis.CodevaWriting = Object.freeze({
  localGrammar: localCheck,
  assessment(status, issues, text) {
    if (text.trim().length < 3) return { state: 'limited', title: 'Add a sentence to check', detail: 'Local rules check common English errors. AI proofreading can review grammar and clarity.' }
    if (text.length > 6000) return { state: 'limited', title: 'This draft is too long for one check', detail: 'Check a selection of up to 6,000 characters. The full draft has not been reviewed.' }
    if (status === 'checking') return { state: 'checking', title: 'AI proofreading in progress', detail: 'Your draft stays unchanged while Codic checks it.' }
    if (status === 'complete') return { state: issues.length ? 'suggestions' : 'complete', title: issues.length ? `${issues.length} suggestion${issues.length === 1 ? '' : 's'} to review` : 'No suggestions from this AI check', detail: 'AI reviewed this draft. Review suggestions in context; checks can miss errors.' }
    return { state: status === 'unavailable' ? 'unavailable' : 'local', title: issues.length ? `${issues.length} local suggestion${issues.length === 1 ? '' : 's'}` : 'Full proofreading has not run', detail: status === 'unavailable' ? 'AI proofreading is unavailable. Only limited local English rules ran; your text has not passed a full check.' : 'Only limited local English rules ran. Sign in to request AI proofreading.' }
  },
  issueKey(issue) { return JSON.stringify([issue.start, issue.end, issue.original, issue.suggestion]) },
  dictionaryWords(value) {
    const words = Array.isArray(value) ? value : String(value || '').split(/[,\n]+/)
    const seen = new Set()
    return words.map(word => String(word).trim()).filter(word => {
      const key = word.normalize('NFKC').toLocaleLowerCase()
      if (!/^[\p{L}\p{M}][\p{L}\p{M}\p{N}'’_-]{0,63}$/u.test(word) || seen.has(key)) return false
      seen.add(key); return true
    }).slice(0, 200)
  },
  filterDictionary(issues, dictionary) {
    const words = new Set((dictionary || []).map(word => word.normalize('NFKC').toLocaleLowerCase()))
    return issues.filter(issue => issue.type !== 'spelling' || !words.has(issue.original.normalize('NFKC').toLocaleLowerCase()))
  },
  metrics(text) { return analyzeDraft(text).measured },
  isSitePaused(host, sites) {
    return (sites || []).some(site => host === site || host.endsWith(`.${site}`))
  },
  normalizeIssues(text, incoming) {
    const result = [], cursors = new Map()
    for (const item of (Array.isArray(incoming) ? incoming : []).slice(0, 100)) {
      if (typeof item?.original !== 'string' || !item.original || typeof item.suggestion !== 'string' || item.lowConfidence || item.original === item.suggestion) continue
      const start = Number.isInteger(item.start) && item.start >= 0 && text.slice(item.start, item.start + item.original.length) === item.original
        ? item.start : text.indexOf(item.original, cursors.get(item.original) || 0)
      if (start < 0) continue
      const end = start + item.original.length
      cursors.set(item.original, end)
      if (result.some(i => start < i.end && end > i.start)) continue
      result.push({ original: item.original, suggestion: item.suggestion, start, end,
        ...(item.source ? { source: item.source === 'local' ? 'local' : 'ai' } : {}),
        type: ['grammar', 'spelling', 'punctuation', 'clarity'].includes(item.type) ? item.type : 'grammar',
        reason: typeof item.reason === 'string' ? item.reason.slice(0, 300) : 'Suggested correction' })
    }
    return result.sort((a, b) => a.start - b.start)
  },
  applyIssues(text, issues) {
    let result = text
    for (const issue of [...issues].sort((a, b) => b.start - a.start)) {
      if (result.slice(issue.start, issue.end) !== issue.original) throw new Error('Text changed. Check it again before applying suggestions.')
      result = result.slice(0, issue.start) + issue.suggestion + result.slice(issue.end)
    }
    return result
  },
})
