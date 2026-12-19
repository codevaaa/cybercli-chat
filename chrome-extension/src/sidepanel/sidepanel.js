import { ICONS } from '../lib/icons.js'
import { streamCompletion, getToken, fetchMe, apiJSON } from '../lib/config.js'
import { renderMarkdown, normalizeCitations, messageMarkdown } from '../lib/markdown.js'
import { initTheme } from '../lib/theme.js'
import { accountKey, newConversation, normalizeWorkspace, chatHistory, makeSource, readSourceFile, sourcePrompt, sourceReferences, tabCandidates, SOURCE_LIMIT, HISTORY_LIMIT, MESSAGE_LIMIT } from '../lib/workspace.js'
import { draftDiff, buildRevision, visibleIssues } from '../lib/review.js'
import { analyzeDraft, wordLimit } from '../lib/insights.js'
import { setupPageActions } from './page-actions.js'
import '../lib/writing.js'

const $ = id => document.getElementById(id)
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const { normalizeIssues, applyIssues, filterDictionary, dictionaryWords, localGrammar } = globalThis.CodevaWriting
let workspace = { conversations: [], activeId: null }, storageKey = null, view = 'chat'
let activeRequest = null, writingRequest = null, authGeneration = 0, deleted = null
let windowId, pendingAction, pendingTimer, modelGeneration = 0
let issueFilter = 'all', rewriteCandidate = null, writingUndo = [], writingRedo = []
let sources = [], sourceRevision = 0, tabChoices = [], attachingTab = false
const attachedTabs = new WeakMap()
let writeSnapshot = '', writeIssues = [], saveChain = Promise.resolve(), draftTimer, checkpointAt = 0
const activeChat = () => workspace.conversations.find(c => c.id === workspace.activeId)
const busy = () => !!activeRequest

function status(text, state = '') { $('sp-status').textContent = text; $('sp-status').dataset.state = state }
const pageActions = setupPageActions(status)
function showView(next) {
  view = next
  for (const name of ['chat', 'write', 'history']) $(`sp-${name}-view`).hidden = !storageKey || name !== view
  document.querySelectorAll('[data-view]').forEach(button => {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  })
  if (view === 'history') renderHistory()
}
function persist() {
  if (!storageKey) return Promise.resolve()
  workspace.conversations = workspace.conversations.filter(c => c.messages.length || c.id === workspace.activeId)
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, HISTORY_LIMIT)
  for (const conversation of workspace.conversations) conversation.messages = conversation.messages.slice(-MESSAGE_LIMIT)
  const value = { ...workspace, draft: $('sp-input').value, writingDraft: $('sp-writing').value, wordLimit: wordLimit($('sp-word-limit').value) }
  // Stay well below Chrome’s local storage quota even after long conversations.
  while (JSON.stringify(value).length > 3000000 && value.conversations.length > 1) {
    const index = value.conversations.findLastIndex(c => c.id !== value.activeId)
    value.conversations.splice(index, 1)
  }
  const key = storageKey, snapshot = structuredClone(value)
  saveChain = saveChain.catch(() => {}).then(() => chrome.storage.local.set({ [key]: snapshot }))
  return saveChain.catch(() => status('Could not save locally. Export your chat to keep a copy.', 'error'))
}
function draftChanged() { clearTimeout(draftTimer); draftTimer = setTimeout(persist, 300) }

async function connectAccount() {
  const generation = ++authGeneration
  const token = await getToken().catch(async () => (await chrome.storage.local.get('authToken')).authToken || null)
  if (generation !== authGeneration) return
  const key = token ? accountKey(token) : null
  if (key !== storageKey) {
    activeRequest?.abort(); writingRequest?.abort()
    activeRequest = null; setBusy(false)
    storageKey = key; deleted = null; writingUndo = []; writingRedo = []
    $('sp-model').value = 'auto'
    modelStatus()
    if (key) loadModels()
    clearPending()
    $('sp-undo-delete').hidden = true
    pageActions.close()
    clearSources()
    const stored = key ? (await chrome.storage.local.get(key))[key] : null
    if (generation !== authGeneration) return
    workspace = normalizeWorkspace(stored)
    if (!activeChat()) { const chat = newConversation(); workspace.conversations.unshift(chat); workspace.activeId = chat.id }
    $('sp-input').value = stored?.draft?.slice(0, 20000) || ''
    $('sp-writing').value = stored?.writingDraft?.slice(0, 6000) || ''
    $('sp-word-limit').value = wordLimit(stored?.wordLimit) ?? ''
    resetWriting(); renderChat()
  }
  $('sp-auth').hidden = !!token
  showView(view)
  if (!token) { status('Sign in to connect your Codic account'); return }
  status('Checking server connection…')
  checkPending().catch(error => status(error.message, 'error'))
  const me = await fetchMe()
  if (generation !== authGeneration) return
  if (!me) { status('Session expired. Please sign in again.', 'error'); return }
  status(me._networkError ? 'Server unavailable. Your local conversations are still here.' : `Connected to Codic · ${me.plan || 'free'} plan`, me._networkError ? 'error' : 'connected')
}

function modelStatus() {
  const warning = $('sp-model').selectedOptions[0]?.dataset.manualOnly === 'true'
  $('sp-model-status').dataset.warning = String(warning)
  $('sp-model-status').textContent = warning ? 'Optional provider · logs traffic for research' : 'Models from your Codic server'
}
async function loadModels() {
  const key = storageKey, generation = ++modelGeneration
  if (!key) return
  try {
    const data = await apiJSON('/models')
    const modelKey = 'selectedModel:' + key
    const selectedModel = (await chrome.storage.local.get(modelKey))[modelKey] || 'auto'
    if (key !== storageKey || generation !== modelGeneration) return
    $('sp-model').replaceChildren(new Option('Automatic routing', 'auto'))
    for (const model of data.models || []) {
      if (!model || model.localOnly || model.id === 'auto' || typeof model.id !== 'string') continue
      const option = document.createElement('option'); option.value = model.id
      option.textContent = `${model.name || model.id}${model.free === false ? ' · paid' : ''}`
      option.title = model.description || ''; option.dataset.manualOnly = String(model.automatic === false)
      $('sp-model').appendChild(option)
    }
    if ([...$('sp-model').options].some(option => option.value === selectedModel)) $('sp-model').value = selectedModel
    modelStatus()
  } catch {
    if (key === storageKey && generation === modelGeneration && $('sp-model').value === 'auto') {
      $('sp-model-status').textContent = 'Catalog unavailable · automatic routing is available'
    }
  }
}

async function loadAgents() {
  const select = $('sp-agent')
  try {
    const data = await apiJSON('/agents')
    const groups = new Map()
    for (const agent of (data.personas || []).slice(0, 250)) {
      if (!agent?.name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(agent.id)) continue
      const label = agent.divisionLabel || agent.division || 'Other'
      if (!groups.has(label)) {
        const group = document.createElement('optgroup')
        group.label = label
        groups.set(label, group)
        select.appendChild(group)
      }
      const option = new Option(agent.name, agent.id)
      option.title = agent.description || ''
      groups.get(label).appendChild(option)
    }
    select.onchange = () => status(select.selectedOptions[0]?.title || 'Codic Assistant')
  } catch { select.title = 'Specialist roles unavailable. You can still use the default assistant.' }
}

function renderChat() {
  const main = $('sp-chat'); main.replaceChildren()
  const messages = activeChat()?.messages || []
  if (!messages.length) {
    main.innerHTML = `<div class="sp-welcome"><h1>What are you working on?</h1><p>Ask a question or attach pages, selected text and files for a closer look.</p><div class="sp-chips">
      <button data-action="summary">${ICONS.list}<strong>Summarize page</strong><small>Preview the current page</small></button>
      <button data-action="compare">${ICONS.lightbulb}<strong>Compare sources</strong><small>Choose pages or files</small></button>
      <button data-action="write">${ICONS.wand}<strong>Polish a draft</strong><small>Review every change</small></button>
      <button data-action="code">${ICONS.code}<strong>Review code</strong><small>Suggest fixes and tests</small></button>
    </div></div>`
    main.querySelectorAll('[data-action]').forEach(button => button.onclick = async () => {
      if (button.dataset.action === 'write') { showView('write'); $('sp-writing').focus(); return }
      if (button.dataset.action === 'summary') {
        if (!await addSource('page')) return
        if (!$('sp-input').value) $('sp-input').value = 'Summarize the main points and practical takeaways of this page.'
        draftChanged()
        $('sp-sources').showModal()
        $('sp-source-list').lastElementChild.querySelector('details').open = true
        return
      }
      $('sp-input').value ||= button.dataset.action === 'code'
        ? 'Review this code for correctness. Explain each issue with a line reference, suggest a focused fix and include regression tests.\n\n'
        : 'Compare these sources. Cite each source, highlight disagreements and identify what remains uncertain.'
      draftChanged()
      $('sp-sources').showModal()
      if (button.dataset.action === 'compare') showTabPicker(true)
    })
  } else messages.forEach((message, index) => messageElement(message, index))
  main.scrollTop = main.scrollHeight
}
function messageElement(message, index) {
  const element = document.createElement('article'); element.className = `sp-msg ${message.role}`
  const label = document.createElement('span'); label.className = 'sp-msg-label'; label.textContent = message.role === 'user' ? 'You' : message.agentName || 'Codic'
  const bubble = document.createElement('div'); bubble.className = 'sp-bubble'
  if (message.role === 'assistant') bubble.innerHTML = renderMarkdown(message.content)
  else bubble.textContent = message.content
  element.append(label, bubble); $('sp-chat').appendChild(element)
  if (message.role === 'user' && message.attached) {
    const note = document.createElement('small')
    note.textContent = 'Sources sent with this message only'
    element.append(note)
  }
  if (message.role === 'assistant' && message.status !== 'streaming') {
    if (message.status) {
      const note = document.createElement('p'); note.className = 'sp-response-note'
      note.textContent = message.status === 'stopped' ? 'Response stopped. You can retry.' : 'This response did not finish. You can retry.'
      element.appendChild(note)
    }
    if (message.sources?.length) renderReferences(element, bubble, message.sources)
    const actions = document.createElement('div'); actions.className = 'sp-msg-actions'
    if (message.content) {
      const copy = document.createElement('button'); copy.className = 'sp-mini-btn'; copy.textContent = 'Copy'
      copy.onclick = () => copyText(messageMarkdown(message), copy); actions.appendChild(copy)
      const find = document.createElement('button')
      find.className = 'sp-mini-btn'; find.textContent = 'Find on page'
      find.setAttribute('aria-haspopup', 'dialog')
      find.onclick = () => pageActions.showFind(message.content)
      actions.appendChild(find)
      for (const block of bubble.querySelectorAll('pre')) {
        const button = document.createElement('button')
        button.className = 'sp-mini-btn copy-code'; button.textContent = 'Copy code'
        button.onclick = () => copyText(block.textContent, button)
        block.after(button)
      }
      if (message.content.length <= 6000) {
        const edit = document.createElement('button')
        edit.className = 'sp-mini-btn'; edit.textContent = 'Edit in Writing'
        edit.onclick = () => {
          saveWritingChange($('sp-writing').value, message.content)
          showView('write'); $('sp-writing').focus()
          $('sp-writing-status').textContent = 'Answer copied into Writing. Undo restores your previous draft.'
        }
        actions.appendChild(edit)
        const insert = document.createElement('button')
        insert.className = 'sp-mini-btn'; insert.textContent = 'Preview insertion'
        insert.setAttribute('aria-haspopup', 'dialog')
        insert.onclick = () => pageActions.showInsert(message.content)
        actions.appendChild(insert)
      }
    }
    if (index === activeChat().messages.length - 1) {
      const retry = document.createElement('button'); retry.className = 'sp-mini-btn'; retry.textContent = message.status ? 'Retry' : 'Regenerate'
      retry.disabled = busy()
      if (activeChat().messages[index - 1]?.attached) {
        retry.textContent = 'Reattach sources'
        retry.onclick = () => {
          $('sp-input').value ||= activeChat().messages[index - 1].content
          $('sp-sources').showModal()
        }
      } else retry.onclick = () => { if (!busy()) { activeChat().messages.splice(index, 1); runPrompt(null) } }
      actions.appendChild(retry)
    }
    element.appendChild(actions)
  }
  return { element, bubble }
}
function renderReferences(element, bubble, sources) {
  function marker(number, label) {
    const source = sources[number - 1]
    const node = document.createElement(source?.url ? 'a' : 'span')
    node.className = 'source-reference'
    node.textContent = label
    node.title = source ? source.title : 'No matching source'
    if (source?.url) {
      node.href = source.url
      node.target = '_blank'
      node.rel = 'noopener noreferrer'
      node.setAttribute('aria-label', `Open source ${number}, ${source.title}`)
    }
    return node
  }
  // Numeric citation destinations always come from the user's attachments.
  for (const link of bubble.querySelectorAll('a')) {
    const match = link.textContent.match(/^\[?(\d{1,3})\]?$/)
    if (match) link.replaceWith(marker(Number(match[1]), `[${match[1]}]`))
  }
  const walker = document.createTreeWalker(bubble, NodeFilter.SHOW_TEXT)
  const nodes = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement.closest('pre,code,a,.source-reference') && /\[\d{1,3}\]/.test(node.data)) nodes.push(node)
  }
  for (const node of nodes) {
    const fragment = document.createDocumentFragment()
    let offset = 0
    for (const match of node.data.matchAll(/\[(\d{1,3})\]/g)) {
      fragment.append(node.data.slice(offset, match.index), marker(Number(match[1]), match[0]))
      offset = match.index + match[0].length
    }
    fragment.append(node.data.slice(offset)); node.replaceWith(fragment)
  }
  const list = document.createElement('details'), heading = document.createElement('summary')
  list.className = 'message-sources'
  heading.textContent = sources.length === 1 ? '1 attached source' : `${sources.length} attached sources`
  list.append(heading)
  sources.forEach((source, i) => list.append(marker(i + 1, `[${i + 1}] ${source.title}`)))
  element.append(list)
}

async function currentPage(type = 'GET_PAGE_CONTENT', chosenTab = null) {
  const revision = sourceRevision
  const tab = chosenTab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
  if (!tab?.id || tab.incognito || !/^https?:/.test(tab.url || '')) throw new Error('Open a regular website first. Chrome pages and the Web Store cannot be read.')
  if (chosenTab) {
    const current = await chrome.tabs.get(tab.id)
    if (!tabCandidates([current]).length || current.url !== tab.url || current.windowId !== tab.windowId || revision !== sourceRevision || !$('sp-sources').open) {
      throw new Error('That tab changed. Refresh the list and choose it again.')
    }
    if (!current.active) await chrome.tabs.update(tab.id, { active: true })
    const active = await chrome.tabs.get(tab.id)
    if (!active.active || active.url !== tab.url || active.windowId !== tab.windowId || revision !== sourceRevision || !$('sp-sources').open) {
      throw new Error('That tab changed. Refresh the list and choose it again.')
    }
  }
  const result = await chrome.tabs.sendMessage(tab.id, { type, expectedUrl: tab.url }, { frameId: 0 }).catch(() => null)
  if (result?.error) throw new Error(result.error)
  if (!result) throw new Error('Could not read this page. Reload the webpage after installing or updating the extension.')
  if (result.url !== tab.url) throw new Error('The page changed. Check the tab and try again.')
  return result
}

function renderTabChoices() {
  const list = $('sp-tab-list')
  list.replaceChildren()
  const choices = tabCandidates(tabChoices, $('sp-tab-query').value)
  if (!choices.length) list.textContent = 'No matching web pages in this window.'
  for (const tab of choices) {
    const row = document.createElement('div'), metadata = document.createElement('div')
    const title = document.createElement('strong'), host = document.createElement('small')
    title.textContent = tab.title; host.textContent = tab.host
    metadata.append(title, host)
    const add = document.createElement('button')
    add.className = 'sp-mini-btn'
    const included = sources.some(source => {
      const attached = attachedTabs.get(source)
      return attached?.id === tab.id && attached.url === tab.url
    })
    add.textContent = included ? 'Attached' : tab.active ? 'Attach' : 'Open & attach'
    add.setAttribute('aria-label', add.textContent + ' ' + tab.title + ' from ' + tab.host)
    add.disabled = included || attachingTab || sources.length >= SOURCE_LIMIT
    add.onclick = async () => {
      if (attachingTab || !storageKey) return
      attachingTab = true
      $('sp-source-note').textContent = 'Reading this tab…'
      renderTabChoices()
      try {
        if (await addSource('page', null, tab)) {
          $('sp-source-list').lastElementChild.querySelector('details').open = true
          $('sp-source-note').textContent = `${sources.length} of ${SOURCE_LIMIT} sources attached. Review below.`
        }
      } finally {
        attachingTab = false
        if (!$('sp-tab-picker').hidden) await showTabPicker(true)
      }
    }
    row.append(metadata, add); list.append(row)
  }
}

async function showTabPicker(open) {
  $('sp-tab-picker').hidden = !open
  $('sp-choose-tabs').setAttribute('aria-expanded', String(open))
  if (!open) {
    tabChoices = []
    $('sp-tab-query').value = ''
    $('sp-tab-list').replaceChildren()
    return
  }
  const revision = sourceRevision
  try {
    const result = await chrome.tabs.query({ currentWindow: true })
    if (revision !== sourceRevision || $('sp-tab-picker').hidden) return
    tabChoices = result.map(({ id, windowId, active, url, title, status, incognito, discarded }) => ({ id, windowId, active, url, title, status, incognito, discarded }))
    renderTabChoices()
  } catch { $('sp-tab-list').textContent = 'Could not list tabs. Refresh to try again.' }
}
function clearSources() {
  sourceRevision++
  sources = []
  showTabPicker(false)
  $('sp-sources').close()
  $('sp-source-note').textContent = ''
  renderSources()
}

function renderSources() {
  const strip = $('sp-source-strip'), list = $('sp-source-list')
  strip.hidden = sources.length === 0
  strip.replaceChildren(); list.replaceChildren()
  for (const source of sources) {
    const chip = document.createElement('button')
    chip.textContent = source.title
    chip.title = `Review ${source.title}`
    chip.onclick = () => { details.open = true; $('sp-sources').showModal() }
    strip.append(chip)
    const row = document.createElement('div'), details = document.createElement('details')
    const summary = document.createElement('summary'), preview = document.createElement('pre')
    summary.textContent = `${source.title} · ${source.kind} · ${source.text.length.toLocaleString()} chars`
    preview.textContent = [source.url, source.text].filter(Boolean).join('\n\n')
    details.append(summary, preview)
    const remove = document.createElement('button')
    remove.className = 'text-btn'; remove.textContent = 'Remove'
    remove.onclick = () => {
      sources = sources.filter(item => item !== source)
      $('sp-source-note').textContent = ''
      renderSources()
      if (!$('sp-tab-picker').hidden) renderTabChoices()
    }
    row.append(details, remove); list.append(row)
  }
}

async function addSource(kind, file, tab) {
  const revision = sourceRevision
  try {
    const source = file ? await readSourceFile(file)
      : makeSource(kind, await currentPage(kind === 'page' ? 'GET_PAGE_CONTENT' : 'GET_SELECTION', tab))
    if (revision !== sourceRevision || !storageKey || busy()) return false
    if (sources.length >= SOURCE_LIMIT) throw new Error('Remove a source before adding another.')
    if (sources.some(item => item.title === source.title && item.url === source.url && item.text === source.text)) throw new Error('This snapshot is already attached.')
    if (tab) attachedTabs.set(source, { id: tab.id, url: tab.url })
    sources.push(source)
    $('sp-source-note').textContent = 'Expand a source to see the exact text.'
    renderSources()
    return true
  } catch (error) {
    if (revision !== sourceRevision) return false
    const message = error instanceof TypeError ? 'Choose a UTF-8 text file.' : error.message
    if ($('sp-sources').open) $('sp-source-note').textContent = message
    else status(message, 'error')
    return false
  }
}
async function send() {
  if (busy()) { activeRequest.abort(); return }
  const text = $('sp-input').value.trim()
  if (!text || !storageKey) return
  const request = new AbortController(); activeRequest = request; setBusy(true)
  try {
    const enriched = sourcePrompt(text, sources)
    if (enriched.length > 240000) throw new Error('This message is too large. Remove a source and try again.')
    const references = sourceReferences(sources)
    clearSources()
    $('sp-input').value = ''; $('sp-input').style.height = 'auto'
    await runPrompt(text, enriched, request, references)
  } catch (error) { status(error.message, 'error') }
  finally { if (activeRequest === request) { activeRequest = null; setBusy(false); checkPending() } }
}
function setBusy(value) {
  $('sp-pending').disabled = value
  $('sp-send').innerHTML = value ? '<span aria-hidden="true">■</span>' : ICONS.send
  $('sp-send').setAttribute('aria-label', value ? 'Stop response' : 'Send message')
  $('sp-new').disabled = value; $('sp-model').disabled = value
  $('sp-agent').disabled = value; $('sp-add-source').disabled = value
}
async function runPrompt(text, requestText = text, controller, references = [], model = $('sp-model').value) {
  if (!storageKey || (!controller && busy())) return
  const chat = activeChat(), key = storageKey
  const request = controller || new AbortController(); activeRequest = request; setBusy(true)
  showView('chat')
  if (text) {
    chat.messages.push({ role: 'user', content: text, ...(requestText !== text ? { attached: true } : {}) })
    if (chat.messages.filter(m => m.role === 'user').length === 1) chat.title = text.replace(/\s+/g, ' ').slice(0, 70)
  }
  const history = chatHistory(chat.messages, requestText)
  if (!history.length) { activeRequest = null; setBusy(false); return }
  const agentId = $('sp-agent').value
  const response = { role: 'assistant', content: '', status: 'streaming',
    ...(references.length ? { sources: references } : {}),
    ...(agentId ? { agentName: $('sp-agent').selectedOptions[0].textContent } : {}) }
  chat.messages.push(response)
  chat.updatedAt = Date.now(); renderChat()
  const element = $('sp-chat').lastElementChild, bubble = element.querySelector('.sp-bubble')
  bubble.innerHTML = '<span class="sp-typing">Thinking…</span>'
  await persist()
  let failure = null, completed = false
  try {
    await streamCompletion({ messages: history, model, agentId, signal: request.signal,
      onToken: token => {
        response.content += token
        if (references.length && token.includes(')')) response.content = normalizeCitations(response.content)
        const main = $('sp-chat'), atBottom = main.scrollHeight - main.scrollTop - main.clientHeight < 100
        bubble.innerHTML = renderMarkdown(response.content)
        if (atBottom) main.scrollTop = main.scrollHeight
        if (Date.now() - checkpointAt > 1200) { checkpointAt = Date.now(); if (key === storageKey) persist() }
      },
      onInfo: info => { if (!response.content) bubble.textContent = String(info || 'Thinking…') },
      onError: error => { failure = error },
      onDone: () => { completed = true },
    })
    if (!completed || !response.content) {
      response.status = failure?.stopped ? 'stopped' : 'error'
      if (key === storageKey) status(failure?.message || 'The server returned no text. Please retry.', 'error')
    } else { delete response.status; if (key === storageKey) status('Response complete · saved in this browser', 'connected') }
  } finally {
    if (key === storageKey) {
      if (activeRequest === request) { activeRequest = null; setBusy(false) }
      renderChat(); await persist(); checkPending()
    }
  }
}
function clearPending() {
  clearTimeout(pendingTimer)
  pendingAction = null
  $('sp-pending').hidden = true
  $('sp-action').close()
  $('sp-pending-text').value = ''
  $('sp-pending-source').querySelector('pre').textContent = ''
  $('sp-pending-target').textContent = ''
}
async function checkPending() {
  const { panelActions = [] } = await chrome.storage.session.get('panelActions')
  const items = panelActions.filter(item => item.windowId === windowId && item.owner === storageKey && item.expires > Date.now())
  if (!items.length) { clearPending(); return }
  if (items[0].id !== pendingAction?.id) {
    clearPending()
    pendingAction = items[0]
    pendingTimer = setTimeout(() => checkPending().catch(() => clearPending()), pendingAction.expires - Date.now() + 10)
  }
  $('sp-pending').hidden = false
  $('sp-pending').textContent = items.length === 1 ? 'Review browser action' : `Review browser actions (${items.length})`
}
function reviewPending() {
  if (!pendingAction || busy()) return
  const { text, source } = pendingAction
  const target = $('sp-model').selectedOptions[0].textContent
  // The catalog can finish loading while the user is reviewing a message.
  $('sp-action').dataset.model = $('sp-model').value
  const warning = $('sp-model-status').dataset.warning === 'true' ? ' This provider logs traffic for research.' : ''
  $('sp-pending-target').textContent = `Send to “${activeChat().title}” with ${target}.${warning}`
  $('sp-pending-text').value = text
  const details = $('sp-pending-source')
  details.hidden = !source
  details.open = false
  details.querySelector('pre').textContent = source ? [source.title, source.url, source.text].join('\n\n') : ''
  $('sp-pending-status').textContent = 'Your current draft and its attachments will stay in the composer.'
  $('sp-action').showModal()
}
async function finishPending(submit) {
  if (busy() || !pendingAction) return
  const item = pendingAction, key = storageKey, chat = activeChat(), model = $('sp-action').dataset.model
  const text = $('sp-pending-text').value.trim()
  if (submit && !text) { $('sp-pending-status').textContent = 'Enter a message to send.'; return }
  const request = new AbortController()
  activeRequest = request; setBusy(true)
  try {
    const result = await chrome.runtime.sendMessage({ type: 'CLAIM_ACTION', id: item.id, windowId })
    if (!result?.ok) throw new Error(result?.error || 'This action expired or has already been handled.')
    if (key !== storageKey || request.signal.aborted || chat !== activeChat()) return
    $('sp-action').close()
    const attached = item.source ? [item.source] : []
    if (submit) await runPrompt(text, sourcePrompt(text, attached), request, sourceReferences(attached), model)
  } catch (error) {
    if ($('sp-action').open) $('sp-pending-status').textContent = error.message
    else status(error.message, 'error')
  } finally {
    if (activeRequest === request) { activeRequest = null; setBusy(false) }
    checkPending().catch(error => status(error.message, 'error'))
  }
}

function renderInsights() {
  const field = $('sp-writing'), text = field.value, limit = $('sp-word-limit')
  const { measured, average, threshold, longest, longCount, clarity, tone, budget, remaining } =
    analyzeDraft(text, { audience: $('sp-goal-audience').value, limit: limit.value })
  const tracker = $('sp-word-tracker'), progress = $('sp-word-progress'), summary = $('sp-limit-summary')
  const invalid = !limit.validity.valid
  limit.setAttribute('aria-invalid', String(invalid))
  tracker.hidden = !budget && !invalid
  progress.hidden = !budget
  progress.max = budget || 1; progress.value = measured.words
  tracker.dataset.over = String(invalid || remaining < 0)
  summary.textContent = invalid ? 'Enter a whole number from 1 to 3,000.'
    : remaining === 0 ? 'At the word limit.' : `${Math.abs(remaining)} ${Math.abs(remaining) === 1 ? 'word' : 'words'} ${remaining > 0 ? 'left' : 'over the limit'}`
  const list = $('sp-insight-list')
  list.replaceChildren()
  function insight(kind, title, explanation, passage, mode, action) {
    const article = document.createElement('article')
    article.dataset.insight = kind
    const label = document.createElement('h3'), titleElement = document.createElement('strong'), detail = document.createElement('p')
    label.textContent = kind
    titleElement.textContent = title
    detail.textContent = explanation
    article.append(label, titleElement, detail)
    if (passage && mode) {
      const buttons = document.createElement('div')
      buttons.className = 'insight-actions'
      const locate = document.createElement('button'), preview = document.createElement('button')
      locate.className = 'text-btn'; locate.textContent = `Select sentence ${passage.number}`
      preview.className = 'sp-mini-btn'; preview.textContent = action
      preview.dataset.guide = mode
      preview.disabled = $('sp-check').disabled
      locate.onclick = () => {
        if (field.value !== text) return
        field.focus(); field.setSelectionRange(passage.start, passage.end)
        field.scrollIntoView({ block: 'nearest' })
      }
      preview.onclick = () => {
        if (field.value === text && storageKey) rewriteDraft(mode, passage)
      }
      buttons.append(locate, preview); article.append(buttons)
    }
    list.appendChild(article)
  }
  if (!longest) {
    list.textContent = 'Start typing to see sentence length, clarity and tone cues.'
    return measured
  }
  insight('Readability', `${average} ${average === 1 ? 'word' : 'words'} per sentence`,
    longCount ? `${longCount} ${longCount === 1 ? 'sentence exceeds' : 'sentences exceed'} the ${threshold}-word guide for this audience. Try splitting the longest one (${longest.words} words).`
      : `Every sentence fits the ${threshold}-word guide for this audience.`,
    longCount ? longest : null, 'simplify', 'AI simplify')
  if (clarity) {
    insight('Clarity', `Try “${clarity.alternative}”`, `“${clarity.phrase}” may be longer than needed. Check that the shorter phrase preserves the meaning.`,
      clarity.passage, 'shorter', 'AI shorten')
  } else {
    insight('Clarity', 'No wordy phrases flagged', 'This local check covers a short list of common English phrases.')
  }
  if (tone) {
    const action = { diplomatic: 'AI soften', confident: 'AI strengthen', direct: 'AI make direct' }[tone.mode]
    insight('Tone', `${tone.label} cue`, `“${tone.phrase}” can sound ${tone.label.toLowerCase()}. ${tone.guidance}`, tone.passage, tone.mode, action)
  } else {
    insight('Tone', 'No strong cue', 'Set a tone in Writing goals and request a rewrite to explore another style.')
  }
  if (budget && remaining < 0 && clarity?.passage !== longest) {
    insight('Length', 'Trim the longest sentence', `Review sentence ${longest.number} first. You need to remove ${-remaining} ${remaining === -1 ? 'word' : 'words'} overall.`,
      longest, 'shorter', 'AI shorten')
  }
  return measured
}

function resetWriting() {
  writingRequest?.abort(); writeSnapshot = ''; writeIssues = []; $('sp-issues').replaceChildren(); $('sp-apply-all').hidden = true
  const text = $('sp-writing').value, measured = renderInsights()
  rewriteCandidate = null; $('sp-rewrite-review').hidden = true
  $('sp-undo-writing').disabled = !writingUndo.length || writingUndo.at(-1).after !== text
  $('sp-redo-writing').disabled = !writingRedo.length || writingRedo.at(-1).before !== text
  $('sp-writing-count').textContent = `${measured.words} ${measured.words === 1 ? 'word' : 'words'} · ${text.length.toLocaleString()} / 6,000 characters`
  $('sp-writing-metrics').textContent = `${measured.sentences} ${measured.sentences === 1 ? 'sentence' : 'sentences'} · ${measured.readingSeconds} sec read`
  $('sp-writing-status').textContent = 'Check your draft to see grammar, spelling, and clarity suggestions.'
}
function renderIssues() {
  const shown = visibleIssues(writeIssues, issueFilter)
  $('sp-issues').innerHTML = writeIssues.map((issue, index) => {
    if (!shown.includes(issue)) return ''
    return `<article class="issue"><small>${esc(issue.type)} · ${issue.source === 'local' ? 'Local rule' : 'AI suggestion'}</small><p><del>${esc(issue.original)}</del> → <ins>${esc(issue.suggestion || '(delete)')}</ins></p><p>${esc(issue.reason)}</p><div class="issue-actions">${issue.type === 'spelling' ? `<button class="sp-mini-btn" data-learn="${index}">Add to dictionary</button>` : ''}<button class="sp-mini-btn" data-dismiss="${index}">Dismiss</button><button class="sp-mini-btn" data-apply="${index}">Apply change</button></div></article>`
  }).join('')
  $('sp-apply-all').hidden = !shown.length
  $('sp-apply-all').textContent = shown.length === 1 ? 'Apply suggestion' : `Apply ${shown.length} visible suggestions`
  if (writeIssues.length && !shown.length) $('sp-issues').textContent = 'No suggestions match this filter.'
  $('sp-issues').querySelectorAll('[data-dismiss]').forEach(button => button.onclick = () => { writeIssues.splice(Number(button.dataset.dismiss), 1); renderIssues() })
  $('sp-issues').querySelectorAll('[data-apply]').forEach(button => button.onclick = () => applyWriting([writeIssues[Number(button.dataset.apply)]]))
  $('sp-issues').querySelectorAll('[data-learn]').forEach(button => button.onclick = async () => {
    const issue = writeIssues[Number(button.dataset.learn)]
    const { settings = {} } = await chrome.storage.local.get('settings')
    const words = dictionaryWords([...(settings.dictionary || []), issue.original])
    await chrome.storage.local.set({ settings: { ...settings, dictionary: words } })
    writeIssues = filterDictionary(writeIssues, words); renderIssues()
    $('sp-writing-status').textContent = 'Dictionary updated for future writing checks.'
  })
}
function saveWritingChange(before, after) {
  if (after.length > 6000) throw new Error('This change would exceed 6,000 characters. Shorten your draft first.')
  writingRedo = []
  writingUndo.push({ before, after }); writingUndo = writingUndo.slice(-10)
  $('sp-writing').value = after; resetWriting(); persist()
}
function setWritingBusy(value) {
  $('sp-check').disabled = value; $('sp-check').textContent = value ? 'Working…' : 'Check writing'
  document.querySelectorAll('[data-rewrite], [data-guide]').forEach(button => { button.disabled = value })
}
async function rewriteDraft(mode, passageRange) {
  const field = $('sp-writing'), text = field.value
  const partial = !!passageRange || field.selectionEnd > field.selectionStart
  const start = passageRange?.start ?? (partial ? field.selectionStart : 0)
  const end = passageRange?.end ?? (partial ? field.selectionEnd : text.length)
  const passage = text.slice(start, end)
  if (passage.trim().length < 2) { $('sp-writing-status').textContent = 'Select at least two characters or add a draft.'; return }
  writingRequest?.abort()
  rewriteCandidate = null; $('sp-rewrite-review').hidden = true
  const controller = new AbortController(), key = storageKey; writingRequest = controller
  setWritingBusy(true); $('sp-writing-status').textContent = 'Preparing a rewrite for you to review…'
  try {
    const { writingGoals = {}, settings = {} } = await chrome.storage.local.get(['writingGoals', 'settings'])
    const result = await apiJSON('/completions/rewrite', { method: 'POST', body: { text: passage, mode, goals: writingGoals, dictionary: settings.dictionary || [] }, signal: controller.signal })
    if (controller.signal.aborted || key !== storageKey || $('sp-writing').value !== text) return
    rewriteCandidate = buildRevision(text, start, end, result)
    $('sp-rewrite-heading').textContent = passageRange ? `Review sentence ${passageRange.number}` : partial ? 'Review selected passage' : 'Review your rewrite'
    $('sp-rewrite-apply').disabled = rewriteCandidate.rewritten.length > 6000
    renderRewrite(); $('sp-rewrite-review').hidden = false
    $('sp-writing-status').textContent = $('sp-rewrite-apply').disabled
      ? 'This version exceeds 6,000 characters. Copy the result or try a shorter rewrite.'
      : 'Rewrite ready. Review it before applying.'
    $('sp-rewrite-review').scrollIntoView({ block: 'nearest' })
  } catch (error) { if (!controller.signal.aborted) $('sp-writing-status').textContent = error.message }
  finally { if (writingRequest === controller) { writingRequest = null; setWritingBusy(false) } }
}
function renderRewrite() {
  if (!rewriteCandidate) return
  const preview = $('sp-rewrite-text')
  const { selected, replacement } = rewriteCandidate
  preview.replaceChildren()
  if (!$('sp-show-diff').checked) { preview.textContent = replacement; return }
  for (const part of draftDiff(selected, replacement)) {
    const node = document.createElement(part.tag)
    node.textContent = part.text
    preview.append(node)
  }
}
function applyWriting(changes) {
  if ($('sp-writing').value !== writeSnapshot) { resetWriting(); return }
  try {
    const old = writeSnapshot, next = applyIssues(old, changes)
    const remaining = writeIssues.filter(i => !changes.includes(i)).map(issue => {
      const delta = changes.filter(c => c.end <= issue.start).reduce((sum, c) => sum + c.suggestion.length - c.original.length, 0)
      return { ...issue, start: issue.start + delta, end: issue.end + delta }
    })
    saveWritingChange(old, next); writeSnapshot = next; writeIssues = remaining
    renderIssues(); $('sp-writing-status').textContent = `${changes.length} change${changes.length === 1 ? '' : 's'} applied. ${remaining.length} remaining.`; persist()
  } catch (error) { $('sp-writing-status').textContent = error.message }
}
async function checkWriting() {
  const text = $('sp-writing').value
  if (text.trim().length < 2) { $('sp-writing-status').textContent = 'Enter at least two characters to check.'; return }
  writingRequest?.abort()
  const controller = new AbortController(); writingRequest = controller
  setWritingBusy(true); $('sp-writing-status').textContent = 'Checking grammar, spelling, and clarity…'
  const key = storageKey
  try {
    const { writingGoals = {}, settings = {} } = await chrome.storage.local.get(['writingGoals', 'settings'])
    const result = await apiJSON('/writing/check', { method: 'POST', body: { text, goals: writingGoals, dictionary: settings.dictionary || [] }, signal: controller.signal })
    if (controller.signal.aborted || key !== storageKey || $('sp-writing').value !== text) return
    if (!Array.isArray(result.issues)) throw new Error('The server returned an invalid proofreading response. Please try again.')
    writeSnapshot = text; writeIssues = filterDictionary(normalizeIssues(text, [...result.issues.map(issue => ({ ...issue, source: 'ai' })), ...localGrammar(text, settings.dictionary || [])]), settings.dictionary || [])
    $('sp-writing-status').textContent = `${writeIssues.length ? `${writeIssues.length} suggestion${writeIssues.length === 1 ? '' : 's'}` : 'No suggestions from this AI check'} · ${result.language || 'Language detected'} · ${result.tone || 'neutral'} tone`
    renderIssues()
  } catch (error) {
    if (!controller.signal.aborted && key === storageKey && $('sp-writing').value === text) {
      const { settings = {} } = await chrome.storage.local.get('settings')
      if (controller.signal.aborted || key !== storageKey || $('sp-writing').value !== text) return
      writeSnapshot = text; writeIssues = localGrammar(text, settings.dictionary || []); renderIssues()
      $('sp-writing-status').textContent = `${error.message} Only limited local English rules ran. Full proofreading has not completed.`
    }
  }
  finally { if (writingRequest === controller) { writingRequest = null; setWritingBusy(false) } }
}
function renderHistory() {
  const query = $('sp-history-search').value.toLowerCase()
  const chats = workspace.conversations.filter(c => c.messages.length && `${c.title} ${c.messages.map(m => m.content).join(' ')}`.toLowerCase().includes(query))
  $('sp-history-list').innerHTML = chats.length ? chats.map(chat => `<div class="history-item"><button class="history-open" data-open="${esc(chat.id)}"><strong>${esc(chat.title)}</strong><small>${chat.messages.length} messages · ${esc(new Date(chat.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</small></button><button class="ic-btn" data-delete="${esc(chat.id)}" aria-label="Delete conversation">${ICONS.trash}</button></div>`).join('') : '<p class="history-empty">No conversations here yet. Start with a question in Assistant.</p>'
  $('sp-history-list').querySelectorAll('[data-open]').forEach(button => button.onclick = () => {
    if (busy()) { status('Stop the current response before switching conversations.'); return }
    clearSources(); workspace.activeId = button.dataset.open; showView('chat'); renderChat(); persist()
  })
  $('sp-history-list').querySelectorAll('[data-delete]').forEach(button => button.onclick = () => {
    if (busy()) { status('Stop the current response before deleting a conversation.'); return }
    deleted = workspace.conversations.find(c => c.id === button.dataset.delete)
    workspace.conversations = workspace.conversations.filter(c => c !== deleted)
    if (!activeChat()) { clearSources(); const chat = newConversation(); workspace.conversations.unshift(chat); workspace.activeId = chat.id; renderChat() }
    $('sp-undo-delete').hidden = false; renderHistory(); persist()
  })
}
async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); if (button) { const label = button.textContent; button.textContent = 'Copied'; setTimeout(() => { button.textContent = label }, 1800) } }
  catch { status('Clipboard access failed. Select and copy the text manually.', 'error') }
}
async function cycleTheme() {
  const { settings = {} } = await chrome.storage.local.get('settings')
  settings.theme = { system: 'light', light: 'dark', dark: 'system' }[settings.theme || 'system'] || 'system'
  await chrome.storage.local.set({ settings }); themeLabel(settings.theme)
}
function themeLabel(theme = 'system') {
  $('sp-theme').title = `Theme: ${theme} · click to change`; $('sp-theme').setAttribute('aria-label', `Theme: ${theme} · click to change`)
}
async function init() {
  windowId = (await chrome.windows.getCurrent()).id
  $('sp-pending').onclick = reviewPending
  $('sp-pending-close').onclick = () => $('sp-action').close()
  $('sp-pending-send').onclick = () => finishPending(true)
  $('sp-pending-dismiss').onclick = () => finishPending(false)
  $('sp-logo').innerHTML = ICONS.logo; $('sp-auth-logo').innerHTML = ICONS.logo
  $('sp-settings').innerHTML = ICONS.settings; $('sp-send').innerHTML = ICONS.send
  $('sp-signin').onclick = () => chrome.runtime.sendMessage({ type: 'OPEN_AUTH' }).catch(error => status(error.message, 'error'))
  $('sp-settings').onclick = () => chrome.runtime.openOptionsPage()
  $('sp-theme').onclick = cycleTheme
  $('sp-send').onclick = send
  $('sp-input').onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); if (!busy()) send() } }
  $('sp-input').oninput = () => { $('sp-input').style.height = 'auto'; $('sp-input').style.height = Math.min($('sp-input').scrollHeight, 144) + 'px'; draftChanged() }
  $('sp-model').onchange = () => {
    modelGeneration++
    modelStatus()
    if (storageKey) chrome.storage.local.set({ ['selectedModel:' + storageKey]: $('sp-model').value }).catch(() => status('Could not save your model choice.', 'error'))
  }
  $('sp-new').onclick = () => { if (busy() || !storageKey) return; clearSources(); const chat = newConversation(); workspace.conversations.unshift(chat); workspace.activeId = chat.id; $('sp-input').value = ''; showView('chat'); renderChat(); persist(); $('sp-input').focus() }
  document.querySelectorAll('[data-view]').forEach(button => button.onclick = () => showView(button.dataset.view))
  $('sp-add-source').onclick = () => $('sp-sources').showModal()
  $('sp-choose-tabs').onclick = () => showTabPicker($('sp-tab-picker').hidden)
  $('sp-refresh-tabs').onclick = () => showTabPicker(true)
  $('sp-tab-query').oninput = renderTabChoices
  $('sp-sources').onclose = () => { sourceRevision++; showTabPicker(false) }
  $('sp-finish-sources').onclick = $('sp-use-sources').onclick = () => $('sp-sources').close()
  document.querySelectorAll('[data-source]').forEach(button => {
    button.onclick = () => button.dataset.source === 'file' ? $('sp-source-file').click() : addSource(button.dataset.source)
  })
  $('sp-source-file').onchange = event => {
    const [file] = event.target.files
    if (file) addSource('file', file)
    event.target.value = ''
  }
  $('sp-writing').oninput = () => { writingRedo = []; resetWriting(); draftChanged() }
  $('sp-word-limit').oninput = () => { renderInsights(); draftChanged() }
  $('sp-open-insights').onclick = () => {
    $('sp-insights-title').focus({ preventScroll: true })
    $('sp-insights').scrollIntoView({ block: 'start' })
  }
  $('sp-check').onclick = checkWriting
  $('sp-apply-all').onclick = () => applyWriting(visibleIssues(writeIssues, issueFilter))
  $('sp-copy-draft').onclick = () => copyText($('sp-writing').value, $('sp-copy-draft'))
  $('sp-insert-draft').onclick = () => pageActions.showInsert($('sp-writing').value)
  $('sp-import').onclick = async () => {
    try {
      const key = storageKey, original = $('sp-writing').value
      const result = await currentPage('GET_SELECTION')
      if (key !== storageKey || original !== $('sp-writing').value) return
      if (!result.text?.trim()) throw new Error('Select text on the webpage first.')
      saveWritingChange(original, result.text.slice(0, 6000))
      $('sp-writing-status').textContent = result.text.length > 6000 ? 'Imported the first 6,000 characters. Undo restores your previous draft.' : 'Selection imported. Undo restores your previous draft.'
    }
    catch (error) { $('sp-writing-status').textContent = error.message }
  }
  document.querySelectorAll('[data-rewrite]').forEach(button => button.onclick = () => rewriteDraft(button.dataset.rewrite))
  $('sp-rewrite-apply').onclick = () => {
    if (!rewriteCandidate || $('sp-writing').value !== rewriteCandidate.original) { resetWriting(); return }
    saveWritingChange(rewriteCandidate.original, rewriteCandidate.rewritten)
    $('sp-writing-status').textContent = 'Rewrite applied. You can undo this change.'
  }
  $('sp-show-diff').onchange = renderRewrite
  $('sp-rewrite-copy').onclick = () => copyText(rewriteCandidate?.replacement || '', $('sp-rewrite-copy'))
  $('sp-rewrite-dismiss').onclick = () => { rewriteCandidate = null; $('sp-rewrite-review').hidden = true }
  $('sp-undo-writing').onclick = () => {
    const change = writingUndo.at(-1)
    if (!change || change.after !== $('sp-writing').value) return
    writingRedo.push(writingUndo.pop()); $('sp-writing').value = change.before; resetWriting(); persist()
    $('sp-writing-status').textContent = 'Last change undone.'
  }
  $('sp-redo-writing').onclick = () => {
    const change = writingRedo.at(-1)
    if (!change || change.before !== $('sp-writing').value) return
    writingUndo.push(writingRedo.pop()); $('sp-writing').value = change.after; resetWriting(); persist()
    $('sp-writing-status').textContent = 'Change restored.'
  }
  document.querySelectorAll('[data-issue-filter]').forEach(button => button.onclick = () => {
    issueFilter = button.dataset.issueFilter
    document.querySelectorAll('[data-issue-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)))
    renderIssues()
  })
  const { writingGoals = {} } = await chrome.storage.local.get('writingGoals')
  document.querySelectorAll('[data-writing-goal]').forEach(select => {
    if (writingGoals[select.dataset.writingGoal]) select.value = writingGoals[select.dataset.writingGoal]
    select.onchange = async () => {
      const { writingGoals: current = {} } = await chrome.storage.local.get('writingGoals')
      await chrome.storage.local.set({ writingGoals: { ...current, [select.dataset.writingGoal]: select.value } })
      resetWriting()
    }
  })
  $('sp-history-search').oninput = renderHistory
  $('sp-undo-delete').onclick = () => { if (!deleted) return; workspace.conversations.unshift(deleted); deleted = null; $('sp-undo-delete').hidden = true; renderHistory(); persist() }
  $('sp-export').onclick = () => {
    const chat = activeChat(); if (!chat?.messages.length) { status('Open a conversation before exporting.'); return }
    const text = `# ${chat.title}\n\n` + chat.messages.map(m => `## ${m.role === 'user' ? 'You' : 'Codic'}\n\n${messageMarkdown(m)}`).join('\n\n')
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })), link = document.createElement('a')
    link.href = url; link.download = 'codic-conversation.md'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.panelActions) checkPending().catch(error => status(error.message, 'error'))
    if (area !== 'local') return
    if (changes.authToken) connectAccount().catch(error => status(error.message, 'error'))
    if (changes.settings) themeLabel(changes.settings.newValue?.theme)
    if (changes.panelNotice?.newValue) status(changes.panelNotice.newValue, 'error')
    if (storageKey && changes[storageKey] && changes[storageKey].newValue === undefined) {
      activeRequest?.abort(); activeRequest = null; setBusy(false)
      workspace = { conversations: [], activeId: null }
      pageActions.close(); clearSources(); writingUndo = []; writingRedo = []; deleted = null
      $('sp-undo-delete').hidden = true
      const chat = newConversation(); workspace.conversations.push(chat); workspace.activeId = chat.id
      $('sp-input').value = ''; $('sp-writing').value = ''; $('sp-word-limit').value = ''; resetWriting(); renderChat(); renderHistory()
      status('Local history cleared.')
    }
  })
  window.addEventListener('offline', () => status('You’re offline. Drafts and conversations remain saved here.', 'error'))
  window.addEventListener('online', () => { status('Back online. You can send or retry your message.'); loadModels() })
  await initTheme(); themeLabel((await chrome.storage.local.get('settings')).settings?.theme)
  loadAgents(); await connectAccount()
}
init().catch(error => status(`Workspace could not load: ${error.message}`, 'error'))
