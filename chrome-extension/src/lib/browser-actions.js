// Only the worker mutates the queue. Serializing the read and write also makes
// simultaneous claims from a panel and an extension tab mutually exclusive.
export function createActionQueue(storage) {
  let tail = Promise.resolve()
  function update(change) {
    const result = tail.then(async () => {
      const { panelActions = [] } = await storage.get('panelActions')
      const live = panelActions.filter(item => item.expires > Date.now())
      const value = change(live)
      await storage.set({ panelActions: live })
      return value
    })
    tail = result.catch(() => {})
    return result
  }
  return {
    add(action) {
      return update(items => {
        if (items.length >= 16) throw new Error('Review or dismiss a pending browser action first.')
        items.push({ ...action, id: crypto.randomUUID(), expires: Date.now() + 300000 })
      })
    },
    claim(id, owner, windowId) {
      return update(items => {
        const index = items.findIndex(item => item.owner === owner && item.windowId === windowId)
        if (index < 0 || items[index].id !== id) return false
        items.splice(index, 1)
        return true
      })
    },
    clear() { return update(items => { items.length = 0 }) },
  }
}

// captureVisibleTab targets a window. Pin its contents to the initiating tab
// and document, including visibility changes that happen while Chrome captures.
export async function beginCapture(tab, tabs) {
  const target = { frameId: 0 }
  const error = 'Capture stopped because the active page changed. Keep the source tab selected.'
  const identity = async () => {
    const current = await tabs.get(tab.id)
    if (!current.active || current.windowId !== tab.windowId || current.url !== tab.url || current.pendingUrl) throw new Error(error)
    const state = await tabs.sendMessage(tab.id, { type: 'CAPTURE_IDENTITY' }, target)
    if (!state?.id || state.hidden || state.url !== tab.url) throw new Error(error)
    return state.id
  }
  const id = await identity()
  return {
    async send(message) {
      const result = await tabs.sendMessage(tab.id, { ...message, captureId: id }, target)
      if (!result || result.error) throw new Error(result?.error || error)
      return result
    },
    async image() {
      if (await identity() !== id) throw new Error(error)
      const image = await tabs.captureVisibleTab(tab.windowId, { format: 'png' })
      if (!image || await identity() !== id) throw new Error(error)
      return image
    },
  }
}
