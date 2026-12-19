import { test } from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown, normalizeCitations, messageMarkdown } from './markdown.js'

test('formats headings, lists, code, bold and safe links', () => {
  const html = renderMarkdown('# Title\n- **one**\n- `two`\n\n```js\na < b\n```\n[Docs](https://example.com)')
  for (const expected of ['<h1>Title</h1>', '<ul>', '<strong>one</strong>', '<code>two</code>', '<pre><code>a &lt; b</code></pre>', 'rel="noopener noreferrer"']) assert.ok(html.includes(expected))
})
test('raw HTML, unsafe URLs, and attribute injection remain inert', () => {
  const html = renderMarkdown('<img src=x onerror=alert(1)>\n[x](javascript:alert(1))\n[x](https://example.com/"onclick="alert)')
  assert.ok(!html.includes('<img'))
  assert.ok(!html.includes('href="javascript:'))
  assert.ok(!html.includes('"onclick="'))
  assert.ok(html.includes('&quot;onclick=&quot;'))
})

test('numbered links lose model destinations in answers, copies and exports without changing code', () => {
  const claim = 'See [1](https://other.invalid/) and [2](http://other.invalid/) or [other](https://other.test/).'
  const normalized = 'See [1] and [2] or [other](https://other.test/).'
  const code = '`[1](https://example.test/)`\n```md\n[1](https://example.test/)\n```'
  assert.equal(normalizeCitations(claim + '\n' + code), normalized + '\n' + code)
  assert.equal(messageMarkdown({ content: claim }), claim)
  const sources = [{ title: 'Attached [report]\nQ1', url: 'https://approved.test/page' }, { title: 'notes.txt' }]
  assert.equal(messageMarkdown({ content: claim, sources }),
    normalized + '\n\n### Attached sources\n\n1. Attached \\[report\\] Q1 — <https://approved.test/page>\n2. notes.txt')
})
