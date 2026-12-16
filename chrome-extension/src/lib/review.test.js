import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draftDiff, buildRevision, visibleIssues } from './review.js'
import { chatHistory, makeSource, normalizeWorkspace, readSourceFile, sourcePrompt, sourceReferences, tabCandidates } from './workspace.js'

test('bounded Unicode diffs reconstruct both drafts, including long drafts', () => {
  for (const [a, b] of [['', 'Hi'], ['A B C', ''], ['Plan!', 'Plan!'], ['किताब 😃 with a cat', 'किताब 😃 for my cat!'],
    ['a '.repeat(1200), 'b '.repeat(1000)], ['<div>', '<img src=x>']]) {
    const parts = draftDiff(a, b)
    assert.equal(parts.filter(p => p.tag !== 'ins').map(p => p.text).join(''), a)
    assert.equal(parts.filter(p => p.tag !== 'del').map(p => p.text).join(''), b)
  }
})
test('rewrite targets a selected passage and rejects a stale or invalid response', () => {
  const result = { original: 'Hi', rewritten: 'Hello\r\nthere' }
  assert.equal(buildRevision('Hi! Hi!', 4, 6, result).rewritten, 'Hi! Hello\nthere!')
  for (const bad of [null, {}, { ...result, original: 'Ho' }, { ...result, rewritten: ' ' }]) {
    assert.throws(() => buildRevision('Hi', 0, 2, bad), /invalid rewrite/)
  }
})
test('filtered apply excludes hidden suggestions', () => {
  const issues = [{ type: 'clarity' }, { type: 'grammar' }, { type: 'spelling' }]
  assert.deepEqual(visibleIssues(issues, 'correctness'), issues.slice(1))
  assert.deepEqual(visibleIssues(issues, 'clarity'), issues.slice(0, 1))
  assert.deepEqual(visibleIssues(issues, 'all'), issues)
})
test('attachments are limited, URLs shed credentials and transient query state', async () => {
  const url = 'https://a:b@example.test/notes?abc=123#xyz'
  const page = makeSource('page', { url, content: 'a'.repeat(16000) })
  const selected = makeSource('selection', { url, text: 'Hello' })
  assert.equal(page.text.length, 15000)
  assert.equal(page.url, 'https://example.test/notes')
  assert.equal(selected.text, 'Hello')
  assert.throws(() => makeSource('other', {}))
  assert.throws(() => makeSource('selection', { url, text: '' }))
  assert.throws(() => makeSource('file', { content: '\0' }))
  assert.throws(() => sourcePrompt('Question', Array(5).fill(page)))
  assert.equal(sourcePrompt('Question', []), 'Question')
  assert.match(sourcePrompt('Question', [page, selected]), /untrusted/)
  const file = new File(['export const x = 1'], 'code.js')
  assert.equal((await readSourceFile(file)).title, 'code.js')
  for (const bad of [null, { size: 300000 }, new File(['a'], '.env.local'), new File(['b'.repeat(16000)], 'notes.txt'), new File([Uint8Array.of(255)], 'binary')]) {
    await assert.rejects(readSourceFile(bad))
  }
})
test('history drops legacy page snapshots, injects only the current request and caps total characters', () => {
  const messages = [{ role: 'user', content: 'Question', request: 'old page data' }, { role: 'assistant', content: 'Response' }, { role: 'user', content: 'Next' }]
  const restored = normalizeWorkspace({ conversations: [{ id: 'a', messages }] }).conversations[0].messages
  assert.equal(restored[0].request, undefined)
  assert.equal(restored[0].attached, true)
  assert.equal(chatHistory(restored, 'current page').at(-1).content, 'current page')
  assert.ok(!JSON.stringify(chatHistory(messages)).includes('old page'))
  assert.throws(() => chatHistory(messages, 'a'.repeat(240001)))
  assert.equal(chatHistory(messages, 'a'.repeat(239997)).length, 1)
  assert.deepEqual(chatHistory(messages.slice(1)), [{ role: 'user', content: 'Next' }])
})

test('source citations use only bounded web references, with no tab identifiers or snapshots in history', () => {
  const sources = [
    { title: 'Brief', url: 'https://name:test@example.test/page?q=hidden#section', tabId: 20, text: 'private snapshot' },
    { title: 'File', url: 'https://example.test/file', kind: 'file' },
    { url: 'javascript:alert(1)' }, { url: 'invalid' }, { title: 'Extra' },
  ]
  const references = [{ title: 'Brief', url: 'https://example.test/page' }, { title: 'File' }, { title: 'Source 3' }, { title: 'Source 4' }]
  assert.deepEqual(sourceReferences(sources), references)
  assert.equal(sourceReferences([{ title: 'a'.repeat(300) }])[0].title.length, 180)
  const messages = [{ role: 'user', content: 'Compare', sources }, { role: 'assistant', content: 'Answer [1]', sources }]
  const restored = normalizeWorkspace({ conversations: [{ id: 'a', messages }] }).conversations[0].messages
  assert.equal(restored[0].sources, undefined)
  assert.deepEqual(restored[1].sources, references)
  assert.equal(chatHistory(restored)[1].sources, undefined)
  assert.match(sourcePrompt('Compare', sources.slice(0, 2)), /"number":1,.*"number":2/)
})

test('tab picker lists only loaded regular web tabs and searches by local title or host', () => {
  const page = { id: 9, windowId: 1, status: 'complete', title: 'Report', url: 'https://example.test/hiddenpath?q=secret' }
  const tabs = [
    page, { ...page, id: 4, title: '', url: 'http://second.test:333/path', active: true },
    ...[{ id: -1 }, { status: 'loading' }, { incognito: true }, { discarded: true }, { url: 'https://' },
      { url: 'chrome://settings' }, { url: 'file:///tmp/private' }].map(value => ({ ...page, ...value })), null,
  ]
  assert.deepEqual(tabCandidates(tabs).map(tab => tab.id), [4, 9])
  assert.equal(tabCandidates(tabs, ' SECOND ')[0].title, 'second.test')
  assert.equal(tabCandidates(tabs, 'port')[0].windowId, 1)
  assert.equal(tabCandidates(tabs, 'second')[0].host, 'second.test:333')
  assert.equal(tabCandidates(tabs, 'secret').length, 0)
  assert.equal(tabCandidates(tabs, 'hiddenpath').length, 0)
})
