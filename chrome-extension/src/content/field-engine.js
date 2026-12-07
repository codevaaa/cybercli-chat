import { createChecker } from './checker.js'
import { createCard } from './card.js'
import { FieldSession } from './field-session.js'
import { resolveField, isCheckable, deepActiveElement } from './field-dom.js'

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
  const root = document.documentElement
  root.setAttribute('data-codeva-fields', '1')
  let settings = { grammar: true, disabledSites: [], dictionary: [] }
  let writingGoals = {}
  let consent = false
  let auth = { value: false, at: 0 }
  const sessions = new WeakMap()
  const live = new Set()
  let active = null, card = null, hoverTimer = null, leaveTimer = null, frame = 0

  const checker = createChecker({ request: async body => {
    try {
      const timeout = new Promise(resolve => setTimeout(() => resolve({ error: 'timeout' }), 30000))
      return await Promise.race([chrome.runtime.sendMessage({ type: 'API_REQUEST', endpoint: '/writing/check', body }), timeout])
    } catch (error) { return { error: String(error?.message || error) } }
  } })

  const enabled = () => settings.grammar !== false && !isSitePaused(location.hostname, settings.disabledSites)
  const ctx = {
    mode: 'closed',
    settings: () => ({ ...settings, goals: writingGoals }),
    get card() { return card ||= createCard(document, ctx.mode) },
    cardOpen: () => !!card?.isOpen,
    checker,
    async isSignedIn() {
      if (Date.now() - auth.at < 20000) return auth.value
      try { auth = { value: (await chrome.runtime.sendMessage({ type: 'AUTH_STATE' }))?.signedIn === true, at: Date.now() } }
      catch { auth = { value: false, at: Date.now() } }
      return auth.value
    },
    invalidateAuth() { auth.at = 0 },
    hasConsent() { return consent === true },
    async grantConsent() {
      consent = true
      await chrome.storage.local.set({ writingConsent: true })
    },
    signIn() { chrome.runtime.sendMessage({ type: 'OPEN_AUTH' }).catch(() => {}) },
    async addToDictionary(word) {
      const { settings: current = {} } = await chrome.storage.local.get('settings')
      await chrome.storage.local.set({ settings: { ...current, dictionary: [...new Set([...(current.dictionary || []), word])].slice(0, 200) } })
    },
    async pauseSite() {
      const { settings: current = {} } = await chrome.storage.local.get('settings')
      await chrome.storage.local.set({ settings: { ...current, disabledSites: [...new Set([...(current.disabledSites || []), location.hostname])] } })
    },
  }

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) sessions.get(entry.target)?.reposition()
  }) : null

  function sessionFor(field) {
    if (!field || !enabled() || !isCheckable(field)) return null
    let session = sessions.get(field)
    if (!session) {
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
    const session = sessionFor(field)
    if (active && active !== session) active.blur()
    active = session
    session?.focus()
  }

  const fieldOf = event => resolveField(event.composedPath?.()[0] || event.target)
  const sessionOf = event => { const field = fieldOf(event); return field ? sessions.get(field) : null }

  document.addEventListener('focusin', event => activate(fieldOf(event)), true)
  document.addEventListener('focusout', event => { sessionOf(event)?.blur() }, true)
  document.addEventListener('input', event => {
    const field = fieldOf(event)
    if (!field) return
    const session = sessions.get(field) || sessionFor(field)
    if (session && active !== session) activate(field)
    session?.input()
  }, true)
  document.addEventListener('compositionstart', event => sessionOf(event)?.setComposing(true), true)
  document.addEventListener('compositionend', event => sessionOf(event)?.setComposing(false), true)
  document.addEventListener('keydown', event => { if (event.key === 'Escape') card?.hide() }, true)

  // Underlines do not take pointer events, so hover is a hit test against the
  // measured rectangles.
  document.addEventListener('mousemove', event => {
    if (!active) return
    const { clientX: x, clientY: y } = event
    const item = active.hit(x, y)
    if (item) {
      clearTimeout(leaveTimer)
      clearTimeout(hoverTimer)
      hoverTimer = setTimeout(() => active?.showIssue(item), 120)
    } else if (card?.isOpen && !card.contains(x, y)) {
      clearTimeout(hoverTimer)
      clearTimeout(leaveTimer)
      leaveTimer = setTimeout(() => card.hide(), 250)
    } else if (!item) clearTimeout(hoverTimer)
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
    if (changes.settings) applySettings(changes.settings.newValue)
    if (changes.writingGoals) writingGoals = changes.writingGoals.newValue || {}
    if (changes.writingConsent) { consent = changes.writingConsent.newValue === true; checker.clear(); active?.schedule(0) }
    if (changes.authToken) { auth.at = 0; checker.clear(); active?.schedule(0) }
  })
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type === 'TRIGGER_GRAMMAR' && active) { ctx.invalidateAuth(); checker.clear(); active.seq++; active.schedule(0) }
  })

  chrome.storage.local.get(['settings', 'writingGoals', 'writingConsent']).then(stored => {
    writingGoals = stored.writingGoals || {}
    consent = stored.writingConsent === true
    applySettings(stored.settings)
    const focused = deepActiveElement()
    if (focused) activate(resolveField(focused))
  }).catch(() => {})
}
