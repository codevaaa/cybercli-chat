import { createChecker } from './checker.js'
import { createCard } from './card.js'
import { FieldSession } from './field-session.js'
import { resolveField, isCheckable, deepActiveElement } from './field-dom.js'
import { installPageActions } from './page-actions.js'

// Entry point for the field engine, bundled by build.mjs into dist/field-engine.js
// and injected into every frame. One FieldSession per editable element.
if (!globalThis.__codevaFieldEngine) {
  globalThis.__codevaFieldEngine = true
  start()
}

function isSitePaused(host, sites) {
  return (sites || []).some(site => host === site || host.endsWith(`.${site}`))
}

function start() {
  const topOrigin = Array.from(location.ancestorOrigins || []).at(-1)
  const topHost = topOrigin && topOrigin !== 'null' ? new URL(topOrigin).hostname : location.hostname
  const root = document.documentElement
  root.setAttribute('data-codeva-fields', '1')
  let settings = { grammar: true, disabledSites: [], dictionary: [] }
  let writingGoals = {}
  let consent = false
  let settingsLoaded = false
  if (window.top === window) installPageActions(() => !settingsLoaded || isSitePaused(topHost, settings.disabledSites))
  let auth = { value: false, at: 0 }
  const sessions = new WeakMap()
  const live = new Set()
  let active = null, card = null, hoverTimer = null, leaveTimer = null, frame = 0

  async function request(endpoint, body) {
    let timer
    try {
      const timeout = new Promise(resolve => { timer = setTimeout(() => resolve({ error: 'timeout' }), 30000) })
      return await Promise.race([chrome.runtime.sendMessage({ type: 'API_REQUEST', endpoint, body }), timeout])
    } catch (error) { return { error: String(error?.message || error) } }
    finally { clearTimeout(timer) }
  }
  const checker = createChecker({ request: body => request('/writing/check', body) })

  const enabled = () => settings.grammar !== false && !isSitePaused(location.hostname, settings.disabledSites)
    && !isSitePaused(topHost, settings.disabledSites)
  const ctx = {
    mode: 'closed',
    settings: () => ({ ...settings, goals: writingGoals }),
    get card() { return card ||= createCard(document, ctx.mode, () => settings.theme || 'system') },
    rewrite: body => request('/completions/rewrite', body),
    cardOpen: () => !!card?.isOpen,
    checker,
    async isSignedIn() {
      if (Date.now() - auth.at < 20000) return auth.value
      try { auth = { value: (await chrome.runtime.sendMessage({ type: 'AUTH_STATE' }))?.signedIn === true, at: Date.now() } }
      catch { auth = { value: false, at: Date.now() } }
      return auth.value
    },
    invalidateAuth() { auth.at = 0 },
    hasConsent() { return settingsLoaded && consent === true && enabled() },
    async grantConsent() {
      await chrome.storage.local.set({ writingConsent: true })
    },
    signIn() { chrome.runtime.sendMessage({ type: 'OPEN_AUTH' }).catch(() => {}) },
    async addToDictionary(word) {
      const { settings: current = {} } = await chrome.storage.local.get('settings')
      await chrome.storage.local.set({ settings: { ...current, dictionary: [...new Set([...(current.dictionary || []), word])].slice(0, 200) } })
    },
    async pauseSite() {
      const { settings: current = {} } = await chrome.storage.local.get('settings')
      await chrome.storage.local.set({ settings: { ...current, disabledSites: [...new Set([...(current.disabledSites || []), topHost])] } })
    },
  }

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) sessions.get(entry.target)?.reposition()
  }) : null

  function sessionFor(field) {
    if (!field || !enabled() || !isCheckable(field)) return null
    let session = sessions.get(field)
    if (!session) {
      for (const old of [...live]) {
        if (!old.field.isConnected || (old !== active && live.size >= 8)) dropSession(old)
      }
      session = new FieldSession(field, ctx)
      sessions.set(field, session)
      live.add(session)
      resizeObserver?.observe(field)
    }
    return session
  }

  function dropSession(session) {
    live.delete(session)
    sessions.delete(session.field)
    resizeObserver?.unobserve(session.field)
    session.destroy()
    if (active === session) active = null
  }

  function activate(field) {
    if (active?.field === field && active.focused && isCheckable(field)) return
    clearTimeout(hoverTimer)
    const session = sessionFor(field)
    if (active && active !== session) { card?.hide(false); active.blur() }
    active = session
    session?.focus()
  }

  const fieldOf = event => resolveField(event.composedPath?.()[0] || event.target)
  const sessionOf = event => { const field = fieldOf(event); return field ? sessions.get(field) : null }

  document.addEventListener('focusin', event => {
    if (!card?.owns(event.target)) activate(fieldOf(event))
  }, true)
  document.addEventListener('focusout', event => {
    if (!card?.owns(event.relatedTarget)) sessionOf(event)?.blur()
  }, true)
  document.addEventListener('pointerdown', event => {
    if (card?.isOpen && !card.owns(event.target)) card.hide(false)
  }, true)
  document.addEventListener('input', event => {
    const field = fieldOf(event)
    if (!field) return
    if (!isCheckable(field)) {
      if (sessions.has(field)) { card?.hide(); dropSession(sessions.get(field)) }
      return
    }
    if (field !== active?.field && deepActiveElement() !== field) {
      const existing = sessions.get(field)
      if (existing) dropSession(existing)
      return
    }
    const session = sessions.get(field) || sessionFor(field)
    if (session === active && session) { clearTimeout(hoverTimer); card?.hide() }
    if (session && active !== session && deepActiveElement() === field) activate(field)
    session?.input()
  }, true)
  document.addEventListener('compositionstart', event => sessionOf(event)?.setComposing(true), true)
  document.addEventListener('compositionend', event => sessionOf(event)?.setComposing(false), true)
  document.addEventListener('keydown', event => {
    if (event.isComposing || card?.owns(event.target)) return
    if (event.key === 'Escape' && card?.isOpen) { clearTimeout(hoverTimer); card.hide(); return }
    if (event.code !== 'KeyW' || !event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.repeat) return
    if (!active?.focused || active !== sessionOf(event) || !isCheckable(active.field)) return
    event.preventDefault()
    event.stopPropagation()
    clearTimeout(hoverTimer)
    clearTimeout(leaveTimer)
    active.openPanel(active.field.getBoundingClientRect(), true)
  }, true)

  // Underlines do not take pointer events, so hover is a hit test against the
  // measured rectangles.
  document.addEventListener('mousemove', event => {
    if (!active?.focused || card?.pinned) return
    const { clientX: x, clientY: y } = event
    const item = active.hit(x, y)
    if (item) {
      clearTimeout(leaveTimer)
      clearTimeout(hoverTimer)
      hoverTimer = setTimeout(() => {
        if (!card?.pinned && active?.focused && active.issues.includes(item.issue)) active.showIssue(item)
      }, 120)
    } else if (card?.isOpen && !card.contains(x, y)) {
      clearTimeout(hoverTimer)
      clearTimeout(leaveTimer)
      leaveTimer = setTimeout(() => { if (!card.pinned) card.hide() }, 250)
    } else { clearTimeout(hoverTimer); clearTimeout(leaveTimer) }
  }, { capture: true, passive: true })

  const reposition = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      for (const session of [...live]) {
        if (!session.field.isConnected) dropSession(session)
        else session.reposition()
      }
    })
  }
  addEventListener('scroll', reposition, { capture: true, passive: true })
  addEventListener('resize', reposition, { passive: true })

  function applySettings(value) {
    settings = { grammar: true, disabledSites: [], dictionary: [], ...(value || {}) }
    ctx.mode = settings.debugOpenShadow ? 'open' : 'closed'
    if (!enabled()) { card?.hide(); for (const session of [...live]) dropSession(session) }
    else for (const session of live) { session.ignored.clear(); session.refresh(); if (session.focused) session.schedule(0) }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return
    if (changes.settings || changes.authToken || changes.writingConsent || changes.writingGoals) {
      checker.clear(); card?.hide()
      for (const session of live) { session.invalidate(); session.history.clear() }
    }
    if (changes.writingGoals) writingGoals = changes.writingGoals.newValue || {}
    if (changes.writingConsent) consent = changes.writingConsent.newValue === true
    if (changes.authToken) auth.at = 0
    if (changes.settings || changes.authToken || changes.writingConsent || changes.writingGoals) {
      applySettings(changes.settings ? changes.settings.newValue : settings)
    }
  })
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'TRIGGER_GRAMMAR' && active?.focused) { ctx.invalidateAuth(); checker.clear(); active.invalidate(); active.schedule(0) }
  })

  chrome.storage.local.get(['settings', 'writingGoals', 'writingConsent']).then(stored => {
    writingGoals = stored.writingGoals || {}
    consent = stored.writingConsent === true
    applySettings(stored.settings)
    settingsLoaded = true
    const focused = deepActiveElement()
    if (focused) activate(resolveField(focused))
  }).catch(() => {})
}
