import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyTheme, type ThemeInput } from './theme'
import { parseRoute, signInReturnHash, RouteHistory, settingsHash, type Route } from './router'
import { settingsClient, useDesktopSettings } from './settingsClient'
import { SettingsPage } from './settings/SettingsPage'
import { CommandPalette, type PaletteEntry } from './CommandPalette'
import { COMMAND_EVENT, emitCommand } from './commandEvents'
import { Shell } from './Shell'
import { needsWelcome } from './welcome/welcomeLogic'
import { acceleratorFromEvent, buildKeymap, isMenuSafeAccelerator, MENU_OWNED_COMMANDS, sanitizeOverrides } from '../../shared/commands'

const LegacyApp = lazy(() => import('../App'))

/** Registry commands that open a settings page. */
const COMMAND_TO_SETTINGS: Record<string, string> = {
  settings: 'general-settings',
  keyboardShortcuts: 'keyboard-shortcuts',
  showKeyboardShortcuts: 'keyboard-shortcuts',
  mcpSettings: 'mcp-settings',
  personalitySettings: 'personalization',
}
const COMMAND_TO_ROUTE: Record<string, string> = { openSkills: '#/skills', openPlugins: '#/plugins', manageTasks: '#/automations' }

export { COMMAND_EVENT } from './commandEvents'

/**
 * Routes:
 * - `#/classic` keeps the original workbench (it still runs chats through the old in-process runtime).
 * - `#/new`, `#/local/:id`, `#/projects`, `#/archive`, `#/skills`, `#/plugins`, `#/automations`, `#/first-run`
 *   render the Codex-style shell on the app-server.
 * - `#/settings/:slug` is an overlay over whichever of the two is underneath.
 * The workbench stays mounted (hidden) so running tasks and drafts survive navigation.
 */
export default function AppRoot() {
  const values = useDesktopSettings()
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash))
  const [base, setBase] = useState<Route>(() => { const r = parseRoute(window.location.hash); return r.name === 'settings' ? { name: 'home' } : r })
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [session, setSession] = useState(0)
  const [petDraft,setPetDraft] = useState<{text:string} | null>(null)
  useEffect(()=>window.codic?.companion?.onPrompt(text=>{
    if(window.location.hash==='#/classic') return
    setPaletteOpen(false)
    setPetDraft({text})
    if (window.location.hash.startsWith('#/settings') || !window.location.hash) window.location.hash=lastBaseHash.current==='#/'?'#/new':lastBaseHash.current
  }),[])
  const history = useRef(new RouteHistory())
  const lastBaseHash = useRef('#/')

  useEffect(() => { settingsClient.start() }, [])

  useEffect(() => {
    history.current.record(window.location.hash || '#/')
    const on = (event: HashChangeEvent) => {
      const r = parseRoute(window.location.hash)
      if (r.name === 'login') {
        const source = new URL(event.oldURL).hash
        sessionStorage.setItem('codic-login-return', sessionStorage.getItem('codic-signed-out') ? '#/new' : signInReturnHash(source))
        sessionStorage.removeItem('codic-signed-out')
      }
      setRoute(r)
      if (r.name !== 'settings') { setBase(r); lastBaseHash.current = window.location.hash || '#/' }
      history.current.record(window.location.hash || '#/')
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  useEffect(() => {
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)')
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const apply = () => applyTheme(document, values as unknown as ThemeInput, dark?.matches ?? true, motion?.matches ?? false)
    apply()
    dark?.addEventListener?.('change', apply)
    motion?.addEventListener?.('change', apply)
    return () => { dark?.removeEventListener?.('change', apply); motion?.removeEventListener?.('change', apply) }
  }, [values])

  // Resume a browser attempt only on default startup, after setup and current terms.
  useEffect(() => {
    const initial = window.location.hash
    if (!settingsClient.loaded || !['', '#', '#/'].includes(initial)) return
    if (needsWelcome(values)) { window.location.hash = '#/first-run'; return }
    if (new URLSearchParams(window.location.search).get('new') === '1') { window.location.hash = '#/new'; return }
    let active = true
    const open = (hash: string) => {
      if (active && window.location.hash === initial) window.location.hash = hash
    }
    // A cold-start callback can complete while the pending request is being read.
    const ready = () => open('#/new')
    window.addEventListener('codic-session-ready', ready)
    const resume = async () => {
      try {
        const pending = await window.codic?.auth.pendingSignInDetails()
        open(pending && pending.expiresAt > Date.now() ? '#/login' : '#/new')
      } catch { ready() }
      finally { window.removeEventListener('codic-session-ready', ready) }
    }
    void resume()
    return () => { active = false; window.removeEventListener('codic-session-ready', ready) }
  }, [values])
  useEffect(() => window.codic?.auth.onSignedOut(() => {
    setSession(n=>n+1)
    setPetDraft(null)
    setPaletteOpen(false)
    for (const key of Object.keys(sessionStorage)) if (key.startsWith('codic-draft-')) sessionStorage.removeItem(key)
    sessionStorage.removeItem('codic-login-return')
    if (window.location.hash !== '#/login') {
      sessionStorage.setItem('codic-signed-out','1')
      window.location.hash = '#/login'
    }
  }), [])
  const shellActive = base.name !== 'home'
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const keymap = useMemo(() => buildKeymap(sanitizeOverrides(values.keybindingOverrides)).map, [values.keybindingOverrides])

  const runCommand = useCallback((id: string) => {
    const slug = COMMAND_TO_SETTINGS[id]
    if (slug) { window.location.hash = settingsHash(slug); return }
    if (COMMAND_TO_ROUTE[id]) { window.location.hash = COMMAND_TO_ROUTE[id]; return }
    if (id === 'commandPalette') { setPaletteOpen(true); return }
    if (id === 'navigateBack') { const h = history.current.back(); if (h) window.location.hash = h; return }
    if (id === 'navigateForward') { const h = history.current.forward(); if (h) window.location.hash = h; return }
    if (id === 'logOut') { void window.codic.auth.removeItem('codic-auth').then(() => { window.location.hash = '#/login'; window.location.reload() }).catch(() => window.alert('Sign out failed. Try again.')); return }
    if (id === 'feedback') { void window.codic.app.openWebsite('/contact'); return }
    if (id === 'searchChats' && !shellActive) { setPaletteOpen(true); return }
    // Menu and tray commands that need the shell open it first, then run there.
    if (!shellActive && ['newTask', 'newProjectlessTask', 'temporaryChat'].includes(id)) { window.location.hash = '#/new'; return }
    if (!shellActive && ['openFolder', 'newProject'].includes(id)) { window.location.hash = '#/projects'; return }
    emitCommand(id)
  }, [shellActive])

  useEffect(() => window.codic?.commands?.onCommand(runCommand), [runCommand])
  useEffect(() => {
    const handle = (event: Event) => {
      const id = (event as CustomEvent<{ id: string }>).detail.id
      if (id === 'logOut' || id === 'commandPalette') runCommand(id)
    }
    window.addEventListener(COMMAND_EVENT, handle)
    return () => window.removeEventListener(COMMAND_EVENT, handle)
  }, [runCommand])

  // In-window shortcuts for commands owned by the new screens (the menu only registers a few accelerators).
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const primary = e.ctrlKey || e.metaKey
      if (primary && ((e.shiftKey && e.key.toLowerCase() === 'p') || (!e.shiftKey && e.key.toLowerCase() === 'k'))) { e.preventDefault(); setPaletteOpen(true); return }
      if (!shellActive || route.name === 'settings') return
      const accel = acceleratorFromEvent(e, platform)
      // Keys without a modifier (Enter, Escape, Shift+Tab) stay with the focused control.
      if (!accel || !isMenuSafeAccelerator(accel) || /^Shift\+/.test(accel)) return
      const id = keymap.get(accel)
      if (!id || MENU_OWNED_COMMANDS.has(id)) return
      e.preventDefault()
      runCommand(id)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [shellActive, route.name, runCommand, keymap, platform])

  const runPalette = (entry: PaletteEntry) => {
    setPaletteOpen(false)
    if (entry.run.type === 'settings') window.location.hash = settingsHash(entry.run.slug)
    else if (entry.run.type === 'route') window.location.hash = entry.run.hash
    else runCommand(entry.run.id)
  }

  const back = useCallback(() => { window.location.hash = lastBaseHash.current }, [])
  const settingsOpen = route.name === 'settings'

  return (
    <>
      <div className="cx-workbench-host" aria-hidden={settingsOpen || shellActive} data-hidden={settingsOpen || shellActive}>
        <Suspense fallback={null}><LegacyApp /></Suspense>
      </div>
      {shellActive && <div className="cx-shell-host" aria-hidden={settingsOpen} data-hidden={settingsOpen}><Shell key={session} route={base} petDraft={!settingsOpen?petDraft:null} onDraftPlaced={()=>setPetDraft(null)}/></div>}
      {settingsOpen && route.name === 'settings' && (
        <div className="cx-overlay" role="dialog" aria-label="Settings"><SettingsPage slug={route.slug} onBack={back} /></div>
      )}
      {paletteOpen && <CommandPalette overrides={sanitizeOverrides(values.keybindingOverrides)} onRun={runPalette} onClose={() => setPaletteOpen(false)} />}
    </>
  )
}
