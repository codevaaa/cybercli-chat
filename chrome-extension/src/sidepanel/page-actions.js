const $ = id => document.getElementById(id)

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('Open a regular website in this window first.')
  return tab
}

async function send(tabId, message) {
  const result = await chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => null)
  if (!result) throw new Error('This page is unavailable. Reload the site and try again.')
  if (result.error) throw new Error(result.error)
  return result
}

export function setupPageActions(status) {
  const dialog = $('sp-page-actions'), note = $('sp-page-note')
  const phrase = $('sp-find-phrase'), proposal = $('sp-field-proposal')
  const confirm = $('sp-confirm-field'), find = $('sp-find'), next = $('sp-next-match'), prev = $('sp-prev-match')
  let tabId, revision = 0, previewId, matchIndex = 0
  function reset() {
    revision++
    if (tabId) send(tabId, { type: 'CLEAR_PAGE_ACTION' }).catch(() => {})
    tabId = null; previewId = null; matchIndex = 0
    note.textContent = ''; phrase.value = ''; proposal.textContent = ''
    prev.disabled = next.disabled = confirm.disabled = true
    find.disabled = false
  }
  function close() {
    dialog.close()
    reset()
  }
  dialog.addEventListener('cancel', reset)
  $('sp-cancel-page-action').onclick = close
  function open(filling) {
    reset()
    $('sp-find-controls').hidden = filling
    $('sp-insert-controls').hidden = !filling
    $('sp-action-heading').textContent = filling ? 'Review insertion' : 'Find on page'
    dialog.showModal()
    return revision
  }
  async function run(message) {
    const current = revision
    const tab = await activeTab()
    if (revision !== current) return
    if (tabId && tabId !== tab.id) throw new Error('Your active tab changed. Close this preview and start again.')
    tabId = tab.id
    const result = await send(tab.id, message)
    if (revision === current) return result
  }
  function showFind(answer) {
    const selected = window.getSelection()?.toString()?.trim()
    const excerpt = selected && answer.includes(selected) ? selected : answer.match(/[“"]([^”"\n]{3,250})[”"]/)?.[1]
    open(false)
    phrase.value = excerpt?.slice(0, 250) || ''
    phrase.focus(); phrase.select()
  }
  async function locate(index) {
    const current = revision
    note.textContent = 'Looking for matching text…'
    prev.disabled = next.disabled = find.disabled = true
    try {
      const result = await run({ type: 'FIND_PAGE_EVIDENCE', phrase: phrase.value, index })
      if (!result) return
      matchIndex = result.current || 0
      note.textContent = result.count ? `Match ${matchIndex + 1} of ${result.count}` : 'No visible matches. Try a shorter quote.'
      if (result.limited) note.textContent += ' Search limit reached.'
      prev.disabled = next.disabled = result.count < 2
    } catch (error) { if (revision === current) note.textContent = error.message }
    finally { if (revision === current) find.disabled = false }
  }
  find.onclick = () => locate(0)
  next.onclick = () => locate(matchIndex + 1)
  prev.onclick = () => locate(matchIndex - 1)
  phrase.oninput = () => { prev.disabled = next.disabled = true; note.textContent = '' }
  phrase.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing && !find.disabled) { event.preventDefault(); locate(0) }
  }
  async function showInsert(text) {
    const current = open(true)
    proposal.textContent = text
    if (!text.trim() || text.length > 6000) {
      note.textContent = 'Choose between 1 and 6,000 characters.'
      return
    }
    note.textContent = 'Checking the focused field…'
    try {
      const target = await run({ type: 'PREVIEW_FIELD' })
      if (!target) return
      if (target.singleLine && /[\r\n]/.test(text)) throw new Error('Choose a multi-line field for this text.')
      previewId = target.id
      note.textContent = target.selected
        ? `Replace ${target.selected} selected characters on ${target.host}.`
        : `Insert at the cursor on ${target.host}.`
      confirm.textContent = target.selected ? 'Replace selection' : 'Insert text'
      confirm.disabled = false
    } catch (error) { if (revision === current) note.textContent = error.message }
  }
  confirm.onclick = async () => {
    if (!previewId || confirm.disabled) return
    confirm.disabled = true
    const current = revision
    try {
      const result = await run({ type: 'INSERT_FIELD', id: previewId, text: proposal.textContent })
      if (result?.ok) { close(); status('Text inserted. Check the field before sending.', 'connected') }
    } catch (error) { if (revision === current) note.textContent = error.message }
  }
  return { close, showFind, showInsert }
}
