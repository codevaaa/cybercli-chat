import { describe, expect, it } from 'vitest'
import { emptyState, loadThread, reduce, threadItems } from './threadStore'
import { parseBlocks, parseInline, safeHref, lastCodeBlock } from './markdown'
import { displayPath, parseUnifiedDiff, summarizeDiff, toSplitRows } from './diff'
import { cycleEffort, mentionAtCaret, planSend, presetFor, shouldSubmit } from './composer/composerLogic'
import { buildSidebarGroups, flattenGroups, relativeTime } from './sidebar/sidebarModel'
import { commentsToPrompt } from './panels/WorkspacePanel'
import { itemSearchText } from './thread/ThreadView'
import { itemsToMarkdown } from './thread/ThreadItems'
import type { Thread } from './protocol'

const thread = (id: string, over: Partial<Thread> = {}): Thread => ({
  id, preview: `preview ${id}`, modelProvider: 'codeva', createdAt: 1, updatedAt: 1, status: { type: 'idle' }, path: null, cwd: '/repo', forkedFromId: null, name: null, turns: [], ...over,
})
const n = (method: string, params: unknown) => ({ kind: 'notification' as const, method, params })

describe('thread store reducer', () => {
  it('streams agent text and reasoning deltas into items', () => {
    let s = loadThread(emptyState(), thread('t'))
    s = reduce(s, n('turn/started', { threadId: 't', turn: { id: 'u1' } }))
    expect(s.activeTurn.t).toBe('u1')
    s = reduce(s, n('item/agentMessage/delta', { threadId: 't', turnId: 'u1', itemId: 'm', delta: 'Hel' }))
    s = reduce(s, n('item/agentMessage/delta', { threadId: 't', turnId: 'u1', itemId: 'm', delta: 'lo' }))
    s = reduce(s, n('item/reasoning/summaryTextDelta', { threadId: 't', turnId: 'u1', itemId: 'r', delta: 'think', summaryIndex: 1 }))
    const items = threadItems(s, 't')[0].items
    expect(items.find((i) => i.id === 'm')).toMatchObject({ type: 'agentMessage', text: 'Hello' })
    expect(items.find((i) => i.id === 'r')).toMatchObject({ type: 'reasoning', summary: ['', 'think'] })
  })

  it('appends command output, replaces items on completion and clears the active turn', () => {
    let s = loadThread(emptyState(), thread('t'))
    s = reduce(s, n('turn/started', { threadId: 't', turnId: 'u1' }))
    s = reduce(s, n('item/started', { threadId: 't', turnId: 'u1', item: { type: 'commandExecution', id: 'c', command: 'ls', cwd: '/', status: 'inProgress', aggregatedOutput: null, exitCode: null, durationMs: null } }))
    s = reduce(s, n('item/commandExecution/outputDelta', { threadId: 't', turnId: 'u1', itemId: 'c', delta: 'a\n' }))
    expect(threadItems(s, 't')[0].items[0]).toMatchObject({ aggregatedOutput: 'a\n' })
    s = reduce(s, n('item/completed', { threadId: 't', turnId: 'u1', item: { type: 'commandExecution', id: 'c', command: 'ls', cwd: '/', status: 'completed', aggregatedOutput: 'a\n', exitCode: 0, durationMs: 5 } }))
    s = reduce(s, n('turn/completed', { threadId: 't', turn: { id: 'u1', status: 'failed', error: { message: 'boom' } } }))
    expect(s.activeTurn.t).toBeUndefined()
    expect(threadItems(s, 't')[0]).toMatchObject({ status: 'failed', error: 'boom' })
    expect(threadItems(s, 't')[0].items).toHaveLength(1)
  })

  it('tracks pending approvals until resolved, plans, diffs and usage', () => {
    let s = loadThread(emptyState(), thread('t'))
    s = reduce(s, { kind: 'request', method: 'item/commandExecution/requestApproval', id: 7, params: { threadId: 't', turnId: 'u', itemId: 'c', command: 'rm x' } })
    expect(s.pending).toHaveLength(1)
    s = reduce(s, n('serverRequest/resolved', { requestId: 7 }))
    expect(s.pending).toHaveLength(0)
    s = reduce(s, n('turn/plan/updated', { threadId: 't', turnId: 'u', plan: [{ step: 'a', status: 'pending' }] }))
    s = reduce(s, n('turn/diff/updated', { threadId: 't', turnId: 'u', diff: '+x' }))
    s = reduce(s, n('thread/tokenUsage/updated', { threadId: 't', tokenUsage: { total: { inputTokens: 10, outputTokens: 5, totalTokens: 15 }, modelContextWindow: 100 } }))
    expect(s.plans.u).toHaveLength(1)
    expect(s.turnDiffs.u).toBe('+x')
    expect(s.usage.t).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15, contextWindow: 100 })
  })

  it('ignores unknown messages and removes archived threads', () => {
    const s0 = loadThread(emptyState(), thread('t'))
    expect(reduce(s0, n('something/else', {}))).toBe(s0)
    expect(reduce(s0, n('thread/archived', { threadId: 't' })).threads.t).toBeUndefined()
  })
})

describe('markdown', () => {
  it('parses blocks', () => {
    const b = parseBlocks('# Title\n\ntext\nmore\n\n- a\n- b\n\n```ts\nconst x = 1\n```\n> quote\n\n---')
    expect(b.map((x) => x.type)).toEqual(['heading', 'paragraph', 'list', 'code', 'quote', 'rule'])
    expect(b[3]).toEqual({ type: 'code', lang: 'ts', code: 'const x = 1' })
  })
  it('parses inline marks and only allows safe links', () => {
    expect(parseInline('a `b` **c** *d* [e](https://x.y)').map((x) => x.type)).toEqual(['text', 'code', 'text', 'strong', 'text', 'em', 'text', 'link'])
    expect(safeHref('javascript:alert(1)')).toBeNull()
    expect(safeHref('https://ok.test')).toBe('https://ok.test')
    expect(parseInline('<script>x</script>')).toEqual([{ type: 'text', text: '<script>x</script>' }])
  })
  it('finds the last code block', () => {
    expect(lastCodeBlock('```\na\n```\ntext\n```py\nb\n```')).toBe('b')
    expect(lastCodeBlock('none')).toBeNull()
  })
})

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,3 @@
 keep
-old
+new
 end
diff --git a/b.txt b/b.txt
new file mode 100644
--- /dev/null
+++ b/b.txt
@@ -0,0 +1 @@
+hello
`

describe('diff', () => {
  it('parses files, statuses and line numbers', () => {
    const files = parseUnifiedDiff(DIFF)
    expect(files.map(displayPath)).toEqual(['src/a.ts', 'b.txt'])
    expect(files[1].status).toBe('added')
    expect(files[0].hunks[0].lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([['context', 1, 1], ['del', 2, null], ['add', null, 2], ['context', 3, 3]])
    expect(summarizeDiff(files)).toEqual({ files: 2, additions: 2, deletions: 1 })
  })
  it('pairs deletions and additions for split view', () => {
    const rows = toSplitRows(parseUnifiedDiff(DIFF)[0].hunks[0].lines)
    expect(rows).toHaveLength(3)
    expect(rows[1].left?.text).toBe('old')
    expect(rows[1].right?.text).toBe('new')
  })
  it('splits headerless multi-file diffs', () => {
    expect(parseUnifiedDiff('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-c\n+d\n').map(displayPath)).toEqual(['x', 'y'])
  })
})

describe('composer logic', () => {
  const key = (over: Partial<{ key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }>) => ({ key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...over })
  it('applies each Enter behavior', () => {
    expect(shouldSubmit(key({}), 'hi', 'enter')).toBe(true)
    expect(shouldSubmit(key({ shiftKey: true }), 'hi', 'enter')).toBe(false)
    expect(shouldSubmit(key({}), 'hi', 'cmdAlways')).toBe(false)
    expect(shouldSubmit(key({ ctrlKey: true }), 'hi', 'cmdAlways')).toBe(true)
    expect(shouldSubmit(key({}), 'a\nb', 'cmdIfMultiline')).toBe(false)
    expect(shouldSubmit(key({}), 'a', 'cmdIfMultiline')).toBe(true)
    expect(shouldSubmit(key({ metaKey: true }), 'x', 'cmdAlways', 'darwin')).toBe(true)
  })
  it('plans follow-ups by mode', () => {
    expect(planSend(null, 'queue')).toEqual({ type: 'start' })
    expect(planSend('t1', 'steer')).toEqual({ type: 'steer', turnId: 't1' })
    expect(planSend('t1', 'queue')).toEqual({ type: 'queue' })
    expect(planSend('t1', 'interrupt')).toEqual({ type: 'interrupt-then-start', turnId: 't1' })
  })
  it('cycles efforts within the supported set', () => {
    expect(cycleEffort('low', ['low', 'medium', 'high'])).toBe('medium')
    expect(cycleEffort('high', ['low', 'medium', 'high'])).toBe('low')
    expect(cycleEffort('high', ['low', 'medium', 'high'], 1)).toBe('high')
    expect(cycleEffort('medium', ['low', 'medium'], -1)).toBe('low')
  })
  it('maps config to permission presets and finds @ mentions', () => {
    expect(presetFor('never', 'danger-full-access')?.id).toBe('full-access')
    expect(presetFor('untrusted', 'read-only')).toBeNull()
    expect(mentionAtCaret('look at @src/ma', 15)).toEqual({ query: 'src/ma', start: 8 })
    expect(mentionAtCaret('email a@b', 9)).toBeNull()
  })
})

describe('sidebar model', () => {
  const threads = [thread('a', { updatedAt: 3, cwd: '/p1' }), thread('b', { updatedAt: 2, cwd: '/p2' }), thread('c', { updatedAt: 1, cwd: '/p1', name: 'Fix login' })]
  it('groups by project with pinned first', () => {
    const g = buildSidebarGroups(threads, { pinned: ['c'], groupBy: 'project', showProjectsInRecents: false })
    expect(g.map((x) => x.title)).toEqual(['Pinned', 'p1', 'p2'])
    expect(flattenGroups(g)).toEqual(['c', 'a', 'b'])
  })
  it('supports flat recents and search', () => {
    expect(buildSidebarGroups(threads, { pinned: [], groupBy: 'recent', showProjectsInRecents: false }).map((x) => x.key)).toEqual(['recent'])
    expect(flattenGroups(buildSidebarGroups(threads, { pinned: [], groupBy: 'recent', showProjectsInRecents: false, search: 'login' }))).toEqual(['c'])
  })
  it('collects project-less chats into a No project bucket', () => {
    const mixed = [thread('a', { updatedAt: 3, cwd: '/p1' }), thread('x', { updatedAt: 2, cwd: '' }), thread('y', { updatedAt: 1, cwd: '' })]
    const g = buildSidebarGroups(mixed, { pinned: [], groupBy: 'project', showProjectsInRecents: false })
    expect(g.map((x) => x.title)).toEqual(['p1', 'No project'])
    expect(g.find((x) => x.title === 'No project')!.threads.map((t) => t.id)).toEqual(['x', 'y'])
  })
  it('formats relative times', () => {
    const now = 1_700_000_000_000
    expect(relativeTime(now / 1000 - 30, now)).toBe('now')
    expect(relativeTime(now / 1000 - 600, now)).toBe('10m')
    expect(relativeTime(now / 1000 - 7200, now)).toBe('2h')
  })
})

describe('review and transcript helpers', () => {
  it('turns review comments into one prompt', () => {
    expect(commentsToPrompt([])).toBe('')
    expect(commentsToPrompt([{ path: 'a.ts', body: ' rename x ' }])).toBe('Please address these review comments:\n- a.ts: rename x')
  })
  it('builds search text and markdown from items', () => {
    const items = [
      { type: 'userMessage' as const, id: '1', content: [{ type: 'text' as const, text: 'hi' }] },
      { type: 'commandExecution' as const, id: '2', command: 'ls', cwd: '/', status: 'completed' as const, aggregatedOutput: 'out', exitCode: 0, durationMs: 1 },
    ]
    expect(itemSearchText(items[1])).toBe('ls out')
    expect(itemsToMarkdown(items)).toContain('$ ls')
  })
})
