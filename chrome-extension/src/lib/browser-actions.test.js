import test from 'node:test'
import assert from 'node:assert/strict'
import { beginCapture, createActionQueue } from './browser-actions.js'

test('only one panel can claim an action and claims respect account, window and order', async () => {
  let state = { panelActions: [{ expires: 1 }] }
  const queue = createActionQueue({
    get: async () => structuredClone(state),
    set: async value => { state = structuredClone(value) },
  })
  await Promise.all(['one', 'two'].map(text => queue.add({ owner: 'a', windowId: 7, text })))
  const [first, second] = state.panelActions
  assert.equal(first.text, 'one')
  assert.equal(await queue.claim(first.id, 'b', 7), false)
  assert.equal(await queue.claim(first.id, 'a', 8), false)
  assert.equal(await queue.claim(second.id, 'a', 7), false)
  const claim = () => queue.claim(first.id, 'a', 7)
  assert.deepEqual(await Promise.all([claim(), claim()]), [true, false])
  assert.deepEqual(state.panelActions, [second])
  await queue.clear()
  assert.deepEqual(state.panelActions, [])
})

function fixture() {
  const tab = { id: 3, windowId: 7, url: 'https://source.test/', active: true }
  const state = { ...tab, document: 'original', captures: 0 }
  const tabs = {
    get: async () => state,
    sendMessage: async (_, message) => message.type === 'CAPTURE_IDENTITY'
      ? { id: state.document, url: state.url, hidden: false } : message,
    captureVisibleTab: async () => { state.captures++; return 'image' },
  }
  return { tab, tabs, state }
}
test('capture pins the source document for analysis', async () => {
  const { tab, tabs } = fixture()
  const capture = await beginCapture(tab, tabs)
  assert.equal(await capture.image(), 'image')
  assert.equal((await capture.send({ type: 'SCREENSHOT_ANALYSIS' })).captureId, 'original')
})
test('capture stops after tab change, navigation, same-URL reload or switch during capture', async () => {
  for (const change of [{ active: false }, { url: 'https://other.test/' }, { document: 'reloaded' }, { pendingUrl: 'https://next.test/' }]) {
    const { tab, tabs, state } = fixture()
    const capture = await beginCapture(tab, tabs)
    Object.assign(state, change)
    await assert.rejects(capture.image(), /page changed/)
    assert.equal(state.captures, 0)
  }
  const { tab, tabs, state } = fixture()
  const capture = await beginCapture(tab, tabs)
  tabs.captureVisibleTab = async () => { state.active = false; return 'discard' }
  await assert.rejects(capture.image(), /page changed/)
})
