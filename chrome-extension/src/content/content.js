/**
 * Codic Extension — Top-frame content script
 *
 * Field overlays and proofreading live in the bundled field engine.
 *  - Selection toolbar for quick AI actions on any highlighted text
 *  - Captures auth token when the user is on cybermindcli.info
 */

import { isCheckable, isPrivateRegion } from './field-dom.js'

;(function () {
  'use strict'
  if (window.__codevaInjected) return
  window.__codevaInjected = true

  const isSitePaused = (host, sites = []) => sites.some(site => host === site || host.endsWith('.' + site))
  const GRAMMAR_MODEL = 'auto'
  let activeField = null, consent = false
  document.addEventListener('focusin', event => {
    if (isEditable(event.target)) activeField = event.target
  }, true)

  // Active agent persona (from the curated /agents registry). Only the validated
  // agentId is ever sent to the backend; the system prompt lives server-side.
  let activeAgentId = null
  let agentsCache = null // { personas, divisions } — fetched lazily, cached
  chrome.storage.local.get('activeAgentId').then(result => { activeAgentId = result.activeAgentId || null }).catch(() => {})
  let settings = { grammar: true, toolbar: true, floatingIcon: true }
  let authToken = null

  // ── Load settings + token ──────────────────────────────────────────────────
  chrome.storage.local.get(['settings', 'authToken', 'writingConsent'], (r) => {
    settings = { grammar: true, toolbar: true, floatingIcon: true, ...(r.settings || {}) }
    authToken = r.authToken || null
    consent = r.writingConsent === true
    document.documentElement.dataset.codevaTheme = settings.theme || 'system'
    document.documentElement.dataset.codevaPaused = String(isSitePaused(location.hostname, settings.disabledSites))
  })
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.activeAgentId) activeAgentId = changes.activeAgentId.newValue || null
    if (changes.writingConsent) consent = changes.writingConsent.newValue === true
    if (changes.writingConsent || changes.authToken) { clearTimeout(composeTimer); removeGhostOverlay(); lastComposeText = '' }
    if (changes.settings) {
      settings = { grammar: true, toolbar: true, floatingIcon: true, ...(changes.settings.newValue || {}) }
      document.documentElement.dataset.codevaTheme = settings.theme || 'system'
      document.documentElement.dataset.codevaPaused = String(isSitePaused(location.hostname, settings.disabledSites))
      if (!settings.smartCompose || !settings.grammar || isSitePaused(location.hostname, settings.disabledSites)) removeGhostOverlay()
    }
    if (changes.authToken) {
      authToken = changes.authToken.newValue
    }
  })

  // ── Auth capture on cybermindcli.info ───────────────────────────────────────
  if (['https://cybermindcli.info', 'https://www.cybermindcli.info'].includes(location.origin)) {
    let lastToken, lastAttempt = 0
    const pushToken = async (payload, requestId) => {
      const token = payload ? payload.token : localStorage.getItem('sb-access-token')
      if (!requestId && (token === lastToken || (lastToken === undefined && !token && !payload) || Date.now() - lastAttempt < 15000)) return
      lastAttempt = Date.now()
      if (token && !payload && localStorage.getItem('codeva-account-ready') === 'false') {
        if (requestId) window.postMessage({ type: 'CODEVA_EXTENSION_AUTH_RESULT', requestId, ok: false, error: 'Account setup is still finishing. Please try again shortly.' }, location.origin)
        return
      }
      const user = payload?.user || { email: localStorage.getItem('user_email') || '', name: localStorage.getItem('user_name') || '' }
      let refreshToken, expiresAt
      // Read only the SDK session whose access token matches the authenticated
      // website session. Tokens never enter a URL or a page acknowledgement.
      for (let i = 0; token && i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (!/^sb-.+-auth-token$/.test(key)) continue
        try {
          const session = JSON.parse(localStorage.getItem(key))
          if (session.access_token === token) { refreshToken = session.refresh_token; expiresAt = session.expires_at; break }
        } catch { /* Ignore unrelated storage. */ }
      }
      let result
      try {
        result = await chrome.runtime.sendMessage({ type: 'AUTH_TOKEN', token: token || null, user, refreshToken, expiresAt })
        if (result?.ok) lastToken = token
      } catch { result = { error: 'Reload the extension and this page, then try again.' } }
      if (requestId) window.postMessage({ type: 'CODEVA_EXTENSION_AUTH_RESULT', requestId, ok: !!result?.ok, error: result?.error || '' }, location.origin)
    }
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin) return
      if (event.data?.type === 'CYBERCLI_AUTH_SYNC') pushToken(event.data)
      if (event.data?.type === 'CODEVA_EXTENSION_REQUEST_SYNC' && typeof event.data.requestId === 'string' && event.data.requestId.length <= 64) pushToken(null, event.data.requestId)
    })
    window.addEventListener('storage', event => { if (event.key === 'sb-access-token') pushToken() })
    pushToken()
    setInterval(() => pushToken(), 4000)
  }

  // ── Helpers ──────────────────────────────────────────────────────────────
  // Cross-origin requests run in the extension worker using manifest host permissions.
  async function apiRequest(endpoint, body) {
    if (isSitePaused(location.hostname, settings.disabledSites)) throw new Error('Codic writing assistance is paused on this website.')
    const result = await chrome.runtime.sendMessage({ type: 'API_REQUEST', endpoint, body })
    if (!result || result.error) throw new Error(result?.error || 'Extension API connection failed')
    return new Response(result.body, { status: result.status, headers: { 'Content-Type': result.contentType } })
  }
  const esc = (s) => (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  function isEditable(el) {
    if (isSitePaused(location.hostname, settings.disabledSites) || !el || el.disabled || el.readOnly || el.closest?.('.cv-card,.cv-result-card,.cv-diff-card')) return false
    return isCheckable(el)
  }

  function getText(el) {
    return el.value !== undefined ? el.value : el.textContent || ''
  }

  function fieldRange(field, start, end) {
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
    let node, offset = 0, first = null, last = null
    while ((node = walker.nextNode())) {
      const next = offset + node.textContent.length
      if (!first && start <= next) first = [node, start - offset]
      if (end <= next) { last = [node, end - offset]; break }
      offset = next
    }
    if (!first || !last) return null
    const range = document.createRange(); range.setStart(...first); range.setEnd(...last); return range
  }
  function replaceFieldRange(field, start, end, replacement) {
    field.focus()
    if (field.value !== undefined) {
      const old = field.value, value = old.slice(0, start) + replacement + old.slice(end)
      const prototype = field.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(field, value)
      field.setSelectionRange?.(start + replacement.length, start + replacement.length)
    } else {
      const range = fieldRange(field, start, end)
      if (!range) return false
      range.deleteContents(); range.insertNode(document.createTextNode(replacement))
    }
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText', data: replacement }))
    return true
  }
  function captureRewriteTarget(text) {
    const field = activeField
    if (!isEditable(field)) return null
    const snapshot = getText(field)
    if (field.value !== undefined) {
      const raw = snapshot.slice(field.selectionStart, field.selectionEnd)
      if (raw.trim() !== text.trim()) return null
      const start = field.selectionStart + raw.indexOf(text.trim())
      return { field, snapshot, start, end: start + text.trim().length }
    }
    const selection = window.getSelection()
    if (!selection?.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (!field.contains(range.commonAncestorContainer) || range.toString().trim() !== text.trim()) return null
    const prefix = range.cloneRange(); prefix.selectNodeContents(field); prefix.setEnd(range.startContainer, range.startOffset)
    const start = prefix.toString().length + range.toString().indexOf(text.trim())
    return { field, snapshot, start, end: start + text.trim().length }
  }
  function applyRewrite(target, replacement) {
    if (!target?.field?.isConnected || !isEditable(target.field) || getText(target.field) !== target.snapshot) return false
    return replaceFieldRange(target.field, target.start, target.end, replacement)
  }

  async function callAI(prompt, model = GRAMMAR_MODEL) {
    if (!authToken) {
      const r = await chrome.storage.local.get('authToken')
      authToken = r.authToken
    }
    if (!authToken) throw { auth: true }
    const res = await apiRequest('/completions', {
        messages: [{ role: 'user', content: prompt }],
        model,
        stream: false,
        // Inject the active persona (validated server-side by agentId).
        ...(activeAgentId ? { agentId: activeAgentId } : {}),
    })
    if (res.status === 401) { authToken = null; throw { auth: true } }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    // Non-stream returns { content } or SSE fallback — handle both
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('application/json')) {
      const data = await res.json()
      const content = data.content || data.choices?.[0]?.message?.content
      if (data.error || typeof content !== 'string' || !content.trim()) throw new Error(typeof data.error === 'string' ? data.error : 'The server returned no text. Please retry.')
      return content
    }
    // SSE fallback
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = '', out = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      const lines = buf.split('\n'); buf = lines.pop() || ''
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const raw = line.slice(6).trim()
        if (raw === '[DONE]') return out
        try { const p = JSON.parse(raw); if (p.type === 'token') out += p.content } catch {}
      }
    }
    return out
  }


  // ═══════════════════════════════════════════════════════════════════════════
  //  SELECTION TOOLBAR
  // ═══════════════════════════════════════════════════════════════════════════

  const toolbar = document.createElement('div')
  toolbar.className = 'cv-toolbar'
  toolbar.innerHTML = `
    <button data-act="explain"  title="Explain">Explain</button>
    <button data-act="rewrite_formal" title="Improve writing">Improve</button>
    <button data-act="rewrite_shorter" title="Shorten">Shorten</button>
    <button data-act="summarize" title="Summarize">Summarize</button>
    <button data-act="translate" title="Translate">Translate</button>
    <span class="cv-toolbar-brand">Codic</span>`
  document.documentElement.appendChild(toolbar)

  let selectedText = ''

  let selectionTimer
  function hideSelectionToolbar() {
    clearTimeout(selectionTimer)
    selectedText = ''
    toolbar.style.display = 'none'
  }
  document.addEventListener('keydown', event => {
    if (event.code === 'KeyW' && event.shiftKey && event.altKey) hideSelectionToolbar()
  }, true)
  document.addEventListener('mouseup', (e) => {
    if (!settings.toolbar || isSitePaused(location.hostname, settings.disabledSites)) return
    if (e.target.closest('.cv-toolbar')) return
    if (e.target.matches('codeva-card-ui,codeva-field-ui')) { hideSelectionToolbar(); return }
    const field = e.target.closest('input,textarea,[contenteditable]')
    if (isPrivateRegion(e.target) || (field && !isEditable(field))) {
      hideSelectionToolbar()
      return
    }
    clearTimeout(selectionTimer)
    selectionTimer = setTimeout(() => {
      if (!e.target.isConnected || isPrivateRegion(e.target) || (field && !isEditable(field))) return
      const sel = window.getSelection()
      const text = sel.toString().trim()
      if (text.length > 4 && text.length < 8000) {
        selectedText = text
        const range = sel.getRangeAt(0)
        const rect = range.getBoundingClientRect()
        toolbar.style.display = 'flex'
        toolbar.style.top = `${window.scrollY + rect.top - 46}px`
        toolbar.style.left = `${Math.max(8, window.scrollX + rect.left)}px`
      } else if (!e.target.closest('.cv-toolbar')) {
        toolbar.style.display = 'none'
      }
    }, 60)
  })

  toolbar.addEventListener('mousedown', (e) => e.preventDefault())
  toolbar.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.act
      const text = selectedText
      toolbar.style.display = 'none'
      runToolbarAction(action, text)
    })
  })

  // Run a toolbar action IN-PAGE (no dependency on opening the side panel,
  // which needs a user gesture that's lost by the time background handles it)
  const TOOLBAR_PROMPTS = {
    explain: (t) => `Explain this clearly and simply:\n\n"""${t}"""`,
    rewrite_formal: (t) => `Rewrite this in a polished, professional tone. Return ONLY the rewritten text:\n\n"""${t}"""`,
    rewrite_shorter: (t) => `Make this more concise while keeping key info. Return ONLY the shortened text:\n\n"""${t}"""`,
    summarize: (t) => `Summarize this in 3-5 concise bullet points:\n\n"""${t}"""`,
    translate: (t) => `You are an expert translator supporting 100+ languages including 20+ international languages (English, Spanish, French, German, Chinese, Japanese, Korean, Arabic, Russian, Portuguese, Italian, Dutch, Turkish, etc.) and 22+ Indian native languages (Hindi, Bengali, Telugu, Marathi, Tamil, Urdu, Gujarati, Kannada, Malayalam, Punjabi, Odia, Assamese, etc.).\n\nDetect the language of this text. If it's English, translate to Hindi; otherwise translate to fluent English. Show "(detected: <language>)" on a new line at the end:\n\n"""${t}"""`,
  }

  async function runToolbarAction(action, text) {
    if (!text || text.length < 2) return
    const builder = TOOLBAR_PROMPTS[action] || ((t) => t)
    const title = { explain: 'Explanation', rewrite_formal: 'Improved', rewrite_shorter: 'Shortened', summarize: 'Summary', translate: 'Translation' }[action] || 'Result'
    const target = action.startsWith('rewrite') ? captureRewriteTarget(text) : null

    // Show a result card immediately with a loader
    showResultCard(title, null, true)

    try {
      const result = await callAI(builder(text), action.startsWith('rewrite') ? 'gemini/gemini-2.5-flash' : GRAMMAR_MODEL)
      showResultCard(title, result || '(no response)', false, target, result)
    } catch (err) {
      if (err.auth) {
        showResultCard(title, null, false, null, null, true)
      } else {
        showResultCard(title, `⚠ ${err.message || 'Request failed'}`, false)
      }
    }
  }

  // In-page result card (reuses diff-card styling, viewport-centered)
  let resultCard = null
  function showResultCard(title, body, loading, originalForApply, rewritten, authNeeded) {
    closeResultCard()
    const backdrop = document.createElement('div')
    backdrop.className = 'cv-diff-backdrop'
    resultCard = document.createElement('div')
    resultCard.className = 'cv-result-card'

    let inner
    if (authNeeded) {
      inner = `<div class="cv-result-auth"><p>Sign in to Codic to use this feature.</p><button class="cv-signin">Sign in</button></div>`
    } else if (loading) {
      inner = `<div class="cv-result-loading"><span class="cv-reply-spinner"></span> Working…</div>`
    } else {
      inner = `<div class="cv-result-body">${esc(body)}</div>`
    }

    resultCard.innerHTML = `
      <div class="cv-result-head">
        <span class="cv-result-title"><span class="cv-logo-dot" aria-hidden="true"></span> ${title}</span>
        <button class="cv-result-close">✕</button>
      </div>
      ${inner}
      ${!loading && !authNeeded ? `<div class="cv-result-foot">
        ${originalForApply ? '<button class="cv-result-btn primary cv-result-apply">Apply to page</button>' : ''}
        <button class="cv-result-btn secondary cv-result-copy">Copy</button>
      </div>` : ''}`

    document.documentElement.appendChild(backdrop)
    document.documentElement.appendChild(resultCard)

    const close = () => { backdrop.remove(); resultCard?.remove(); resultCard = null }
    backdrop.addEventListener('click', close)
    resultCard.querySelector('.cv-result-close')?.addEventListener('click', close)
    resultCard.querySelector('.cv-signin')?.addEventListener('click', () => chrome.runtime.sendMessage({ type: 'OPEN_AUTH' }))
    resultCard.querySelector('.cv-result-copy')?.addEventListener('click', (e) => {
      navigator.clipboard.writeText(body || rewritten || '').then(() => { e.target.textContent = 'Copied' }).catch(() => { e.target.textContent = 'Copy failed' })
    })
    resultCard.querySelector('.cv-result-apply')?.addEventListener('click', event => {
      if (!event.isTrusted) return
      const applied = originalForApply.insertReply ? originalForApply.insertReply() : applyRewrite(originalForApply, rewritten || body)
      if (applied) close()
      else resultCard.querySelector('.cv-result-apply').textContent = 'Draft changed. Copy this result instead.'
    })
  }
  function closeResultCard() {
    document.querySelectorAll('.cv-result-card, .cv-diff-backdrop').forEach(el => el.remove())
    resultCard = null
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  DIFF VIEW (Original vs Rewritten — before applying)
  // ═══════════════════════════════════════════════════════════════════════════

  function showDiffView(original, rewritten, onApply) {
    closeDiffView()
    const backdrop = document.createElement('div')
    backdrop.className = 'cv-diff-backdrop'
    const diffCard = document.createElement('div')
    diffCard.className = 'cv-diff-card'
    diffCard.innerHTML = `
      <div class="cv-diff-head">
        <h3>Review Changes</h3>
        <button class="cv-diff-close">✕</button>
      </div>
      <div class="cv-diff-body">
        <div class="cv-diff-col">
          <span class="cv-diff-label">Original</span>
          ${esc(original)}
        </div>
        <div class="cv-diff-col">
          <span class="cv-diff-label">Improved</span>
          ${esc(rewritten)}
        </div>
      </div>
      <div class="cv-diff-foot">
        <button class="cv-diff-btn secondary cv-diff-cancel">Cancel</button>
        <button class="cv-diff-btn primary cv-diff-apply">Apply Changes</button>
      </div>`

    document.documentElement.appendChild(backdrop)
    document.documentElement.appendChild(diffCard)

    const close = () => { backdrop.remove(); diffCard.remove() }
    backdrop.addEventListener('click', close)
    diffCard.querySelector('.cv-diff-close').addEventListener('click', close)
    diffCard.querySelector('.cv-diff-cancel').addEventListener('click', close)
    diffCard.querySelector('.cv-diff-apply').addEventListener('click', () => {
      onApply?.(rewritten)
      close()
    })
  }

  function closeDiffView() {
    document.querySelectorAll('.cv-diff-backdrop, .cv-diff-card').forEach(el => el.remove())
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  PROMPT LIBRARY (slash commands: /email, /blog, /code, /review, /tweet)
  // ═══════════════════════════════════════════════════════════════════════════

  const PROMPT_LIBRARY = {
    '/email': 'Write a professional email about: ',
    '/blog': 'Write a blog post introduction about: ',
    '/code': 'Write clean code for: ',
    '/review': 'Review this for quality, clarity, and improvements: ',
    '/tweet': 'Write a compelling tweet about: ',
    '/explain': 'Explain this simply: ',
    '/fix': 'Fix the grammar and improve: ',
    '/translate': 'Translate to English: ',
    '/formal': 'Rewrite in a formal professional tone: ',
    '/casual': 'Rewrite in a casual friendly tone: ',
  }

  let slashMenu = null

  // Lazily fetch the curated agent registry (cached for the page lifetime).
  async function fetchAgents() {
    if (agentsCache) return agentsCache
    const res = await apiRequest('/agents')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    agentsCache = {
      personas: Array.isArray(data?.personas) ? data.personas : [],
      divisions: data?.divisions || {},
    }
    return agentsCache
  }

  function positionSlashMenu(el) {
    const rect = el.getBoundingClientRect()
    slashMenu.style.bottom = `${window.innerHeight - rect.top + 6}px`
    slashMenu.style.left = `${rect.left}px`
  }

  // Render the agent persona picker inside the slash menu. Selecting one sets
  // the active persona for subsequent AI actions (stored + used as agentId).
  async function showAgentMenu(el, filter = '') {
    closeSlashMenu()
    slashMenu = document.createElement('div')
    slashMenu.className = 'cv-slash-menu'
    positionSlashMenu(el)
    slashMenu.innerHTML = `<div class="cv-slash-head">Agents — loading…</div>`
    document.documentElement.appendChild(slashMenu)

    let agents = []
    try {
      const data = await fetchAgents()
      agents = data.personas
    } catch {
      if (slashMenu) slashMenu.innerHTML = `<div class="cv-slash-head">Could not load agents</div>`
      return
    }
    if (!slashMenu) return // closed while loading

    const q = filter.trim().toLowerCase()
    const matches = q
      ? agents.filter(a => a.name.toLowerCase().includes(q) || (a.description || '').toLowerCase().includes(q))
      : agents

    const clearRow = activeAgentId
      ? `<button class="cv-slash-item" data-agent="__clear__">
           <span class="cv-slash-cmd">✕ Clear agent</span>
           <span class="cv-slash-desc">Use the default assistant</span>
         </button>`
      : ''

    slashMenu.innerHTML = `
      <div class="cv-slash-head">Choose an Agent${activeAgentId ? ' (active: ' + esc(agentsCache.personas.find(a => a.id === activeAgentId)?.name || activeAgentId) + ')' : ''}</div>
      ${clearRow}
      ${matches.slice(0, 40).map(a => `
        <button class="cv-slash-item" data-agent="${esc(a.id)}">
          <span class="cv-slash-cmd">${esc(a.emoji || '🎭')} ${esc(a.name)}</span>
          <span class="cv-slash-desc">${esc((a.vibe || a.description || '').slice(0, 40))}</span>
        </button>`).join('') || `<div class="cv-slash-head">No agents match “${esc(filter)}”</div>`}`

    slashMenu.querySelectorAll('.cv-slash-item').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        const id = btn.dataset.agent
        if (id === '__clear__') {
          activeAgentId = null
          chrome.storage.local.remove('activeAgentId')
        } else {
          activeAgentId = id
          chrome.storage.local.set({ activeAgentId: id })
        }
        // Remove the "/agent…" trigger text from the field.
        const currentVal = getText(el)
        const newVal = currentVal.replace(/\/agent\s*$/i, '').replace(/\/\w*$/, '')
        if (el.value !== undefined) { el.value = newVal } else { el.innerText = newVal }
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.focus()
        closeSlashMenu()
      })
    })
  }

  function showSlashMenu(el, filter = '') {
    // Special dynamic command: /agent opens the persona picker.
    if (/^\/agent/i.test(filter)) {
      const rest = filter.replace(/^\/agent\s*/i, '')
      showAgentMenu(el, rest)
      return
    }

    closeSlashMenu()
    const commands = Object.entries(PROMPT_LIBRARY).filter(([cmd]) =>
      cmd.toLowerCase().startsWith(filter.toLowerCase())
    )
    // Surface /agent as a discoverable command too.
    const showAgentEntry = '/agent'.startsWith(filter.toLowerCase())
    if (commands.length === 0 && !showAgentEntry) return

    slashMenu = document.createElement('div')
    slashMenu.className = 'cv-slash-menu'
    positionSlashMenu(el)
    slashMenu.innerHTML = `
      <div class="cv-slash-head">Prompt Library</div>
      ${showAgentEntry ? `
        <button class="cv-slash-item" data-cmd="/agent">
          <span class="cv-slash-cmd">🎭 /agent</span>
          <span class="cv-slash-desc">Pick an expert persona…</span>
        </button>` : ''}
      ${commands.map(([cmd, desc]) => `
        <button class="cv-slash-item" data-cmd="${esc(cmd)}">
          <span class="cv-slash-cmd">${esc(cmd)}</span>
          <span class="cv-slash-desc">${esc(desc.slice(0, 35))}…</span>
        </button>`).join('')}`

    document.documentElement.appendChild(slashMenu)

    slashMenu.querySelectorAll('.cv-slash-item').forEach(btn => {
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        const cmd = btn.dataset.cmd
        if (cmd === '/agent') {
          showAgentMenu(el, '')
          return
        }
        const prefix = PROMPT_LIBRARY[cmd]
        const currentVal = getText(el)
        const newVal = currentVal.replace(/\/\w*$/, '') + prefix
        if (el.value !== undefined) { el.value = newVal } else { el.innerText = newVal }
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.focus()
        closeSlashMenu()
      })
    })
  }

  function closeSlashMenu() {
    if (slashMenu) { slashMenu.remove(); slashMenu = null }
  }

  // Listen for slash commands in editable fields
  document.addEventListener('input', (e) => {
    const el = e.target
    if (!isEditable(el)) return
    const text = getText(el)
    // Match either a plain slash command (/blog) or the /agent picker with an
    // optional trailing filter (/agent front).
    const agentMatch = text.match(/\/agent(\s+[\w-]*)?$/i)
    const slashMatch = text.match(/\/(\w*)$/)
    if (agentMatch) {
      showSlashMenu(el, '/agent' + (agentMatch[1] || ''))
    } else if (slashMatch) {
      showSlashMenu(el, '/' + slashMatch[1])
    } else {
      closeSlashMenu()
    }
  }, true)

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSlashMenu()
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  ENHANCED TOOLBAR → DIFF VIEW for rewrites
  // ═══════════════════════════════════════════════════════════════════════════

  // Override RUN_ACTION to show diff view for rewrite actions
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'REWRITE_RESULT' && msg.original && msg.rewritten) {
      const target = captureRewriteTarget(msg.original)
      showDiffView(msg.original, msg.rewritten, (accepted) => {
        if (!applyRewrite(target, accepted)) navigator.clipboard.writeText(accepted).catch(() => {})
      })
    }
    return false
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  SMART COMPOSE — Ghost-text autocomplete (Tab to accept)
  //  Shows faint predicted text ahead of cursor. Press Tab to accept.
  // ═══════════════════════════════════════════════════════════════════════════

  let ghostOverlay = null
  let ghostText = ''
  let composeTimer = null
  let lastComposeText = ''
  const COMPOSE_DEBOUNCE = 1200
  const COMPOSE_MIN_CHARS = 20

  function createGhostOverlay(field) {
    removeGhostOverlay()
    if (field.tagName.toLowerCase() !== 'textarea' && field.tagName.toLowerCase() !== 'input') return null // only works on textarea/input for now

    ghostOverlay = document.createElement('div')
    ghostOverlay.className = 'cv-ghost-overlay'
    ghostOverlay.setAttribute('aria-hidden', 'true')

    // Position overlay exactly over the field
    const style = window.getComputedStyle(field)
    ghostOverlay.style.cssText = `
      position: absolute; pointer-events: none; white-space: pre-wrap; word-break: break-word;
      font-family: ${style.fontFamily}; font-size: ${style.fontSize}; line-height: ${style.lineHeight};
      padding: ${style.padding}; border: ${style.borderWidth} solid transparent;
      box-sizing: border-box; overflow: hidden; color: transparent;
    `
    field.parentElement.style.position = field.parentElement.style.position || 'relative'
    field.parentElement.appendChild(ghostOverlay)
    positionGhost(field)
    return ghostOverlay
  }

  function positionGhost(field) {
    if (!ghostOverlay) return
    const rect = field.getBoundingClientRect()
    const parentRect = field.parentElement.getBoundingClientRect()
    ghostOverlay.style.top = `${rect.top - parentRect.top}px`
    ghostOverlay.style.left = `${rect.left - parentRect.left}px`
    ghostOverlay.style.width = `${rect.width}px`
    ghostOverlay.style.height = `${rect.height}px`
  }

  function removeGhostOverlay() {
    if (ghostOverlay) { ghostOverlay.remove(); ghostOverlay = null }
    ghostText = ''
  }

  function renderGhost(field, suggestion) {
    if (!suggestion || !field) { removeGhostOverlay(); return }
    if (!ghostOverlay) createGhostOverlay(field)
    if (!ghostOverlay) return

    ghostText = suggestion
    const currentText = getText(field)
    // Show current text as invisible + suggestion as visible ghost
    ghostOverlay.innerHTML = `<span style="color:transparent">${esc(currentText)}</span><span class="cv-ghost-text">${esc(suggestion)}</span>`
    positionGhost(field)
  }

  async function triggerSmartCompose(field) {
    if (!consent || !settings.smartCompose || !settings.grammar) return
    if (!isEditable(field) || field !== document.activeElement || field.value == null || field.selectionStart !== field.value.length) return
    const text = getText(field).trim()
    if (text.length < COMPOSE_MIN_CHARS) return
    if (text === lastComposeText) return
    lastComposeText = text

    // Get writing goals
    const goals = await getWritingGoals()
    const goalsCtx = goals ? `\nWriting style: ${goals.formality} tone, audience: ${goals.audience}, intent: ${goals.intent}.` : ''

    try {
      const prompt = `You are an autocomplete engine. Given the text so far, predict the next 5-15 words the user is likely to type. Return ONLY the predicted continuation (no quotes, no explanation, no preamble).${goalsCtx}\n\nText so far: "${text.slice(-200)}"\n\nContinuation:`
      if (!consent || !settings.smartCompose || !settings.grammar || !isEditable(field) || field !== document.activeElement || getText(field).trim() !== text) return
      const suggestion = await callAI(prompt)
      const clean = suggestion.trim().replace(/^["']|["']$/g, '').slice(0, 80)
      if (clean.length > 3 && field === activeField && document.activeElement === field && getText(field).trim() === text && consent && settings.smartCompose && settings.grammar && isEditable(field)) {
        renderGhost(field, /\s$/.test(field.value) ? clean : ' ' + clean)
      }
    } catch {
      // Silent fail — compose is non-critical
    }
  }

  // Accept ghost text with Tab
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && ghostText && activeField === e.target && consent && settings.smartCompose && settings.grammar && isEditable(activeField) && !e.shiftKey) {
      e.preventDefault()
      const current = getText(activeField), continuation = ghostText
      replaceFieldRange(activeField, current.length, current.length, continuation)
      // Move cursor to end
      if (activeField.setSelectionRange) {
        const len = activeField.value.length
        activeField.setSelectionRange(len, len)
      }
      removeGhostOverlay()
      lastComposeText = getText(activeField).trim()
    }
    // Escape dismisses ghost
    if (e.key === 'Escape' && ghostText) {
      removeGhostOverlay()
    }
  }, true)

  // Trigger compose on typing (debounced)
  document.addEventListener('input', (e) => {
    const el = e.target
    if (el !== activeField || !isEditable(el)) return
    if (!consent || !settings.smartCompose || !settings.grammar) return

    // Remove ghost when user types (they may type something different)
    removeGhostOverlay()
    clearTimeout(composeTimer)
    composeTimer = setTimeout(() => triggerSmartCompose(el), COMPOSE_DEBOUNCE)
  }, true)

  // Remove ghost on blur
  document.addEventListener('focusout', () => { removeGhostOverlay() }, true)

  // ═══════════════════════════════════════════════════════════════════════════
  //  REPLY GENERATOR — Gmail / LinkedIn compose box detection
  //  Shows a "Generate Reply" button when user is in a reply context.
  // ═══════════════════════════════════════════════════════════════════════════

  const GMAIL_COMPOSE_SELECTOR = 'div[aria-label="Message Body"], div.Am.Al.editable, div[g_editable="true"]'
  const LINKEDIN_COMPOSE_SELECTOR = 'div.msg-form__contenteditable, div[data-artdeco-is-focused][contenteditable=true]'

  function detectReplyContext() {
    const isGmail = location.hostname === 'mail.google.com'
    const isLinkedIn = location.hostname === 'linkedin.com' || location.hostname.endsWith('.linkedin.com')
    if (!isGmail && !isLinkedIn) return
    const threadSelector = isGmail ? '.nH.if, .adn.ads, [data-thread-id]' :
      '.msg-overlay-conversation-bubble, .msg-thread, .msg-convo-wrapper'
    const messages = isGmail ? '.a3s.aiL' : '.msg-s-event-listitem__body'

    // Check periodically for compose boxes
    setInterval(() => {
      const selector = isGmail ? GMAIL_COMPOSE_SELECTOR : LINKEDIN_COMPOSE_SELECTOR
      const composeBoxes = document.querySelectorAll(selector)

      composeBoxes.forEach(box => {
        if (box.dataset.cvReply || !box.closest(threadSelector) || !isEditable(box)) return
        box.dataset.cvReply = '1'

        // Create "Generate Reply" button
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'cv-reply-btn'
        btn.innerHTML = `<span class="cv-reply-icon">✨</span> Generate Reply`
        btn.title = 'Let Codic draft a reply based on the conversation'

        btn.addEventListener('click', async (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!e.isTrusted || !isEditable(box)) return
          const thread = box.closest(threadSelector)
          if (!thread) return
          const snapshot = box.innerHTML, url = location.href, token = authToken
          const current = () => url === location.href && token === authToken && isEditable(box) &&
            box.closest(threadSelector) === thread && box.innerHTML === snapshot
          btn.disabled = true
          btn.innerHTML = `<span class="cv-reply-spinner"></span> Writing…`

          try {
            const context = [...thread.querySelectorAll(messages)]
              .filter(el => !el.closest('[contenteditable]') && !isPrivateRegion(el) &&
                !el.querySelector('[data-private],[data-sensitive],[data-codic-ignore]') &&
                el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
              .slice(-4).map(el => el.innerText.trim().slice(0, 500)).join('\n').trim()
            if (!context) throw new Error('No visible messages in this conversation. Select the message text instead.')
            const goals = await getWritingGoals()
            const goalsCtx = goals ? `\nTone: ${goals.formality}. Audience: ${goals.audience}. Intent: ${goals.intent}.` : '\nTone: professional and helpful.'
            if (!current()) return
            const prompt = `You are a reply assistant. Based on the email/message thread below, write a thoughtful, well-structured reply. Keep it concise (2-4 sentences for messages, 4-6 for emails). ${goalsCtx}\n\nConversation:\n"""${context.slice(0, 2000)}"""\n\nReply:`
            const reply = await callAI(prompt, 'gemini/gemini-2.5-flash')
            if (url !== location.href || token !== authToken || !isEditable(box) || box.closest(threadSelector) !== thread) return
            showResultCard('Review reply', reply, false, {
              insertReply() {
                if (!current()) return false
                const block = document.createElement('div')
                block.innerText = reply.trim()
                box.prepend(block)
                box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: reply.trim() }))
                return true
              },
            })
            resultCard.querySelector('.cv-result-apply').textContent = 'Insert before draft'
          } catch (err) {
            if (current()) showResultCard('Review reply', err.message || 'Reply unavailable.', false, null, null, err.auth)
          } finally {
            btn.disabled = false
            btn.innerHTML = `<span class="cv-reply-icon">✨</span> Generate Reply`
          }
        })

        // Position the button above the compose box
        box.parentElement.style.position = box.parentElement.style.position || 'relative'
        box.parentElement.insertBefore(btn, box)
      })
    }, 2000)
  }

  // Start reply detection for Gmail/LinkedIn
  detectReplyContext()

  // ═══════════════════════════════════════════════════════════════════════════
  //  WRITING GOALS — read from storage, inject into prompts
  // ═══════════════════════════════════════════════════════════════════════════

  async function getWritingGoals() {
    try {
      const { writingGoals } = await chrome.storage.local.get('writingGoals')
      return writingGoals || null
    } catch {
      return null
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  YOUTUBE SUMMARIZER — extract transcript, generate TL;DR + timestamps
  // ═══════════════════════════════════════════════════════════════════════════

  if (location.hostname.includes('youtube.com') || location.hostname.includes('youtu.be')) {
    let ytSumBtn = null

    function injectYouTubeSummarizer() {
      if (ytSumBtn) return
      // Wait for the video title/actions to load
      const interval = setInterval(() => {
        const actionsBar = document.querySelector('#actions #top-level-buttons-computed, #menu-container, ytd-menu-renderer')
        if (!actionsBar) return
        clearInterval(interval)

        ytSumBtn = document.createElement('button')
        ytSumBtn.className = 'cv-yt-btn'
        ytSumBtn.innerHTML = `<span>📋</span> Summarize`
        ytSumBtn.title = 'Summarize this video with Codic'
        ytSumBtn.addEventListener('click', handleYouTubeSummarize)
        actionsBar.prepend(ytSumBtn)
      }, 1500)
    }

    async function handleYouTubeSummarize() {
      ytSumBtn.disabled = true
      ytSumBtn.innerHTML = `<span class="cv-reply-spinner"></span> Extracting…`

      try {
        // Extract transcript from YouTube's internal data
        const transcript = await extractYouTubeTranscript()
        if (!transcript) {
          ytSumBtn.innerHTML = `<span>⚠</span> No captions`
          setTimeout(() => { ytSumBtn.innerHTML = `<span>📋</span> Summarize`; ytSumBtn.disabled = false }, 3000)
          return
        }

        ytSumBtn.innerHTML = `<span class="cv-reply-spinner"></span> Summarizing…`
        const title = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, #title h1')?.textContent || 'Video'

        const prompt = `Summarize this YouTube video transcript. Provide:
1. **TL;DR** (2-3 sentences)
2. **Key Points** (5-7 bullet points)
3. **Timestamps** (list notable moments with approximate timestamps if visible in transcript)

Video title: "${title}"
Transcript:
"""${transcript.slice(0, 8000)}"""`

        const summary = await callAI(prompt, 'gemini/gemini-2.5-flash')
        // Send to side panel
        chrome.runtime.sendMessage({ type: 'RUN_ACTION', action: 'custom', text: summary })
        ytSumBtn.innerHTML = `<span>✓</span> Done`
      } catch (err) {
        ytSumBtn.innerHTML = `<span>⚠</span> Failed`
        console.warn('[Codic] YT summary failed:', err)
      }
      setTimeout(() => { ytSumBtn.innerHTML = `<span>📋</span> Summarize`; ytSumBtn.disabled = false }, 4000)
    }

    async function extractYouTubeTranscript() {
      // Method 1: Try to get from YouTube's internal player response
      try {
        const scripts = document.querySelectorAll('script')
        for (const script of scripts) {
          const text = script.textContent
          if (text.includes('captionTracks')) {
            const match = text.match(/"captionTracks":\s*(\[[\s\S]*?\])/)
            if (match) {
              const tracks = JSON.parse(match[1])
              if (tracks.length > 0) {
                const url = tracks[0].baseUrl
                const res = await fetch(url)
                const xml = await res.text()
                // Parse XML transcript
                const lines = xml.match(/<text[^>]*>([\s\S]*?)<\/text>/g) || []
                return lines.map(l => l.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).join(' ')
              }
            }
          }
        }
      } catch {}

      // Method 2: Try to open transcript panel and scrape
      try {
        const transcriptBtn = document.querySelector('[aria-label="Show transcript"], button[aria-label*="transcript"]')
        if (transcriptBtn) {
          transcriptBtn.click()
          await new Promise(r => setTimeout(r, 1500))
          const segments = document.querySelectorAll('ytd-transcript-segment-renderer .segment-text, .ytd-transcript-segment-renderer')
          if (segments.length > 0) {
            const text = Array.from(segments).map(s => s.textContent.trim()).join(' ')
            return text
          }
        }
      } catch {}

      return null
    }

    // Inject on page load and navigation (YouTube is SPA)
    injectYouTubeSummarizer()
    const ytObserver = new MutationObserver(() => {
      if (!document.querySelector('.cv-yt-btn')) { ytSumBtn = null; injectYouTubeSummarizer() }
    })
    ytObserver.observe(document.body, { childList: true, subtree: true })
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  PDF READER — detect PDF viewer, extract text, offer summarize/query
  // ═══════════════════════════════════════════════════════════════════════════

  if (location.pathname.endsWith('.pdf') || document.contentType === 'application/pdf') {
    // Chrome's built-in PDF viewer embeds content in a shadow DOM
    // We inject a floating action bar for PDF actions
    setTimeout(() => {
      const pdfBar = document.createElement('div')
      pdfBar.className = 'cv-pdf-bar'
      pdfBar.innerHTML = `
        <span class="cv-pdf-brand"><span class="cv-logo-dot" aria-hidden="true"></span> Codic</span>
        <button class="cv-pdf-action" data-act="summarize">📋 Summarize PDF</button>
        <button class="cv-pdf-action" data-act="keypoints">🔑 Key Points</button>
        <button class="cv-pdf-action" data-act="ask">❓ Ask about PDF</button>`
      document.body.appendChild(pdfBar)

      pdfBar.querySelectorAll('.cv-pdf-action').forEach(btn => {
        btn.addEventListener('click', async () => {
          const action = btn.dataset.act
          btn.disabled = true
          const origText = btn.innerHTML
          btn.innerHTML = `<span class="cv-reply-spinner"></span>`

          // Try to extract PDF text
          let pdfText = ''
          try {
            // Method: select all text in the viewer
            document.execCommand('selectAll')
            pdfText = window.getSelection()?.toString() || ''
            window.getSelection()?.removeAllRanges()
          } catch {}

          if (!pdfText) {
            pdfText = document.body.innerText || ''
          }

          if (pdfText.length < 50) {
            btn.innerHTML = '⚠ Cannot read PDF'
            setTimeout(() => { btn.innerHTML = origText; btn.disabled = false }, 3000)
            return
          }

          let prompt = ''
          if (action === 'summarize') {
            prompt = `Summarize this PDF document in 5-7 bullet points:\n\n${pdfText.slice(0, 10000)}`
          } else if (action === 'keypoints') {
            prompt = `Extract the 7 most important key points from this PDF:\n\n${pdfText.slice(0, 10000)}`
          } else {
            prompt = `Provide a comprehensive overview of this PDF document — what is it about, key findings, and conclusions:\n\n${pdfText.slice(0, 10000)}`
          }

          try {
            const result = await callAI(prompt, 'gemini/gemini-2.5-flash')
            chrome.runtime.sendMessage({ type: 'RUN_ACTION', action: 'custom', text: result })
          } catch {}

          btn.innerHTML = origText
          btn.disabled = false
        })
      })
    }, 1000)
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  CITATION GENERATOR — generate APA/MLA/Chicago for current page
  // ═══════════════════════════════════════════════════════════════════════════

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'GENERATE_CITATION') {
      const meta = extractPageMeta()
      generateCitation(meta, msg.style || 'apa').then(citation => {
        sendResponse({ citation })
      })
      return true
    }
  })

  function extractPageMeta() {
    const getMeta = (name) => document.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.content || ''
    return {
      title: document.title,
      url: location.href,
      author: getMeta('author') || getMeta('article:author') || getMeta('og:article:author') || '',
      date: getMeta('date') || getMeta('article:published_time') || getMeta('og:article:published_time') || '',
      siteName: getMeta('og:site_name') || location.hostname.replace('www.', ''),
      description: getMeta('description') || getMeta('og:description') || '',
    }
  }

  async function generateCitation(meta, style) {
    const prompt = `Generate a ${style.toUpperCase()} format citation for this webpage. Return ONLY the formatted citation string.

Title: ${meta.title}
URL: ${meta.url}
Author: ${meta.author || 'Unknown'}
Published: ${meta.date || 'n.d.'}
Site: ${meta.siteName}
Accessed: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}

Format: ${style.toUpperCase()}`
    try {
      return await callAI(prompt, 'groq/llama-3.1-8b')
    } catch {
      return `[Citation generation failed — please sign in]`
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  SCREENSHOT → VISION (triggered from background via message)
  // ═══════════════════════════════════════════════════════════════════════════

  const captureDocument = crypto.getRandomValues(new Uint32Array(4)).join('-')
  let visibilityGeneration = 0
  document.addEventListener('visibilitychange', () => { visibilityGeneration++ })
  const captureIdentity = () => captureDocument + '/' + visibilityGeneration
  const validCapture = msg => !document.hidden && msg.captureId === captureIdentity()
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'CAPTURE_IDENTITY') {
      sendResponse({ id: captureIdentity(), url: location.href, hidden: document.hidden })
      return false
    }
    if (msg.type === 'SCREENSHOT_ANALYSIS' && msg.imageData && validCapture(msg)) {
      analyzeScreenshot(msg.imageData).then(analysis => {
        sendResponse({ analysis })
      })
      return true
    }
  })

  async function analyzeScreenshot(base64Image) {
    if (!authToken) {
      const r = await chrome.storage.local.get('authToken')
      authToken = r.authToken
    }
    if (!authToken) return 'Please sign in to use screenshot analysis.'

    try {
      // Send base64 image to Gemini Vision via our completions endpoint
      const prompt = `Analyze this screenshot. Describe what you see, identify any text, UI elements, errors, or notable content. Be detailed and helpful.`
      const messages = [
        { role: 'user', content: [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: base64Image } }] }
      ]
      const res = await apiRequest('/completions', { messages, model: 'gemini/gemini-2.5-flash', stream: false })
      if (!res.ok) return 'Analysis failed (HTTP ' + res.status + ')'

      const ct = res.headers.get('content-type') || ''
      if (ct.includes('application/json')) {
        const data = await res.json()
        return data.content || 'No analysis available'
      }
      // SSE fallback
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = '', out = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const lines = buf.split('\n'); buf = lines.pop() || ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const raw = line.slice(6).trim()
          if (raw === '[DONE]') return out
          try { const p = JSON.parse(raw); if (p.type === 'token') out += p.content } catch {}
        }
      }
      return out || 'No analysis available'
    } catch (err) {
      return `Analysis failed: ${err.message}`
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  USAGE TRACKING — count words improved, prompts run, errors fixed
  // ═══════════════════════════════════════════════════════════════════════════

  async function trackUsage(action, wordsCount = 0) {
    const { usageStats = { promptsRun: 0, wordsImproved: 0, errorsFixed: 0, sessionsToday: 0, lastDate: '' } } = await chrome.storage.local.get('usageStats')
    const today = new Date().toISOString().split('T')[0]
    if (usageStats.lastDate !== today) {
      usageStats.sessionsToday = 0
      usageStats.lastDate = today
    }
    usageStats.promptsRun++
    usageStats.wordsImproved += wordsCount
    if (action === 'grammar') usageStats.errorsFixed++
    usageStats.sessionsToday++
    chrome.storage.local.set({ usageStats })
  }

  // Hook into existing callAI to track usage
  const _originalCallAI = callAI
  callAI = async function(prompt, model) {
    const result = await _originalCallAI(prompt, model)
    const words = (result || '').split(/\s+/).length
    trackUsage('prompt', words)
    return result
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  MEETING NOTES EXTRACTOR — select transcript, get action items + summary
  // ═══════════════════════════════════════════════════════════════════════════

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'EXTRACT_MEETING_NOTES') {
      const selected = window.getSelection()?.toString()?.trim()
      if (!selected || selected.length < 50) {
        sendResponse({ error: 'Select meeting transcript text first (min 50 chars)' })
        return true
      }
      extractMeetingNotes(selected).then(notes => sendResponse({ notes }))
      return true
    }
  })

  async function extractMeetingNotes(transcript) {
    const prompt = `You are a meeting assistant. From the following meeting transcript/notes, extract:

1. **Summary** (3-4 sentences)
2. **Action Items** (bullet list with [Owner] if identifiable)
3. **Key Decisions** (numbered list)
4. **Follow-ups** (things to revisit)

Be concise and actionable. Format with markdown.

Transcript:
"""${transcript.slice(0, 6000)}"""`

    try {
      return await callAI(prompt, 'gemini/gemini-2.5-flash')
    } catch {
      return 'Failed to extract notes. Please sign in.'
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  //  TEAM SNIPPETS — shared reusable prompt templates (chrome.storage.sync)
  // ═══════════════════════════════════════════════════════════════════════════

  // Snippets are stored in chrome.storage.sync so they sync across devices
  // Format: { snippets: [{ id, name, trigger, content, createdAt }] }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'GET_SNIPPETS') {
      chrome.storage.sync.get('snippets', (r) => {
        sendResponse({ snippets: r.snippets || getDefaultSnippets() })
      })
      return true
    }
    if (msg.type === 'SAVE_SNIPPET') {
      chrome.storage.sync.get('snippets', (r) => {
        const snippets = r.snippets || []
        snippets.push({ ...msg.snippet, id: Date.now().toString(36), createdAt: Date.now() })
        chrome.storage.sync.set({ snippets }, () => sendResponse({ ok: true }))
      })
      return true
    }
    if (msg.type === 'DELETE_SNIPPET') {
      chrome.storage.sync.get('snippets', (r) => {
        const snippets = (r.snippets || []).filter(s => s.id !== msg.id)
        chrome.storage.sync.set({ snippets }, () => sendResponse({ ok: true }))
      })
      return true
    }
  })

  function getDefaultSnippets() {
    return [
      { id: 'def1', name: 'Professional Email', trigger: '/promail', content: 'Write a professional email about: {topic}. Include greeting, body, and sign-off.', createdAt: 0 },
      { id: 'def2', name: 'Bug Report', trigger: '/bugreport', content: 'Write a bug report with: Summary, Steps to Reproduce, Expected vs Actual, Environment. Bug: {description}', createdAt: 0 },
      { id: 'def3', name: 'Code Review', trigger: '/cr', content: 'Review this code for: correctness, performance, security, readability. Provide actionable suggestions.\n\n{code}', createdAt: 0 },
      { id: 'def4', name: 'Meeting Agenda', trigger: '/agenda', content: 'Create a meeting agenda for: {topic}. Include: objectives, discussion points, time allocations, action items template.', createdAt: 0 },
      { id: 'def5', name: 'LinkedIn Post', trigger: '/linkedin', content: 'Write a LinkedIn post about: {topic}. Make it engaging, use line breaks, include a call-to-action. Professional but authentic tone.', createdAt: 0 },
    ]
  }

  // Integrate snippets into the slash menu (expand PROMPT_LIBRARY dynamically)
  chrome.storage.sync.get('snippets', (r) => {
    const snippets = r.snippets || getDefaultSnippets()
    snippets.forEach(s => {
      if (s.trigger && !PROMPT_LIBRARY[s.trigger]) {
        PROMPT_LIBRARY[s.trigger] = s.content
      }
    })
  })

  // ═══════════════════════════════════════════════════════════════════════════
  //  FULL-PAGE SCREENSHOT support (GoFullPage-style) — dimension + scroll helpers
  // ═══════════════════════════════════════════════════════════════════════════

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'GET_PAGE_DIMENSIONS' && validCapture(msg)) {
      sendResponse({
        totalHeight: Math.max(
          document.body.scrollHeight, document.documentElement.scrollHeight,
          document.body.offsetHeight, document.documentElement.offsetHeight
        ),
        viewportHeight: window.innerHeight,
        viewportWidth: window.innerWidth,
        devicePixelRatio: window.devicePixelRatio || 1,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      })
      return true
    }
    if (msg.type === 'SCROLL_TO' && validCapture(msg)) {
      window.scrollTo({ left: 0, top: msg.y, behavior: 'instant' })
      // Hide our own UI during capture so it doesn't appear in the screenshot
      const tb = document.querySelector('.cv-toolbar')
      document.documentElement.dataset.codicCapture = 'true'
      if (tb) tb.style.display = 'none'
      sendResponse({ ok: true, y: window.scrollY })
      return true
    }
    if (msg.type === 'RESTORE_CAPTURE' && msg.captureId?.startsWith(captureDocument + '/')) {
      window.scrollTo({ left: msg.x || 0, top: msg.y || 0, behavior: 'instant' })
      delete document.documentElement.dataset.codicCapture
      sendResponse({ ok: true })
    }
  })
})()
