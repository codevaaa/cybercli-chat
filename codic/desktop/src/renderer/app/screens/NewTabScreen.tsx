import { useEffect, useState, type FormEvent } from 'react'
import type { PanelTab } from '../panels/WorkspacePanel'
import { useAppServerQuery } from '../appServerClient'
import { threadTitle, toMs, type Thread } from '../protocol'
import { useProjects } from './Screens'
import { NEW_TAB_TOOLS, type NewTabTool, normalizeOmniboxInput } from './newTabLogic'

export interface NewTabScreenProps {
  onNavigate(hash: string): void
  onOpenPanel(panel: PanelTab): void
}

/**
 * New-tab in-app browser (inventory D): an omnibox with nav controls and an overflow menu, a Tools grid and a
 * Suggested row. The omnibox submit and the back/forward/reload controls drive the real, hardened HTTPS-only Codic
 * Browser window through window.codic.window.openBrowser / browserAction; the Tools grid and Suggested row stay as
 * the start page. Real back/forward enablement lives in the main process and is not exposed to the renderer, so the
 * nav controls activate once a page has been opened in this tab and each action is guarded in the main handler.
 */
export function NewTabScreen({ onNavigate, onOpenPanel }: NewTabScreenProps) {
  const [input, setInput] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [deviceOpen, setDeviceOpen] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { projects } = useProjects()
  const recent = useAppServerQuery<{ data: Thread[] }>('thread/list', { limit: 6 })
  const threads = [...(recent.data?.data ?? [])].sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt)).slice(0, 6)

  useEffect(() => {
    if (!menuOpen) return
    const off = () => setMenuOpen(false)
    window.addEventListener('mousedown', off)
    return () => window.removeEventListener('mousedown', off)
  }, [menuOpen])

  const openBrowser = (url: string) => {
    const api = window.codic?.window
    if (!api) { setError('In-app browsing is unavailable in this build.'); return }
    setError(null)
    void api.openBrowser(url).then(() => setBrowsing(true)).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }
  const browserAction = (action: 'back' | 'forward' | 'reload' | 'external' | 'close') => {
    const api = window.codic?.window
    if (!api) return
    void api.browserAction(action).then(() => { if (action === 'close') setBrowsing(false) }).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const result = normalizeOmniboxInput(input)
    if (!result) return
    openBrowser(result.url)
    setInput('')
  }
  const runTool = (tool: NewTabTool) => {
    if (tool.target.kind === 'route') onNavigate(tool.target.hash)
    else if (tool.target.kind === 'panel') onOpenPanel(tool.target.panel)
    else setDeviceOpen(true)
  }
  const openProject = (path: string) => {
    const ws = window.codic?.workspace
    if (!ws) { onNavigate('#/projects'); return }
    void ws.selectSaved(path).then(() => onNavigate('#/new')).catch(() => onNavigate('#/projects'))
  }

  return (
    <div className="cx-newtab">
      <form className="cx-omnibox" role="search" onSubmit={submit}>
        <button type="button" className="cx-link" aria-label="Back" disabled={!browsing} onClick={() => browserAction('back')}>&larr;</button>
        <button type="button" className="cx-link" aria-label="Forward" disabled={!browsing} onClick={() => browserAction('forward')}>&rarr;</button>
        <button type="button" className="cx-link" aria-label="Reload" disabled={!browsing} onClick={() => browserAction('reload')}>&#x21bb;</button>
        <input className="cx-input cx-omnibox-input" type="text" aria-label="Address" placeholder="Search or enter address" value={input} onChange={(e) => setInput(e.target.value)} />
        <button type="submit" className="cx-button">Go</button>
        <div className="cx-menu-anchor" onMouseDown={(e) => e.stopPropagation()}>
          <button type="button" className="cx-link" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>&hellip;</button>
          {menuOpen && (
            <ul className="cx-popover cx-newtab-menu" role="menu">
              <li role="menuitem" aria-disabled={!browsing} className={browsing ? '' : 'disabled'} onClick={() => { if (browsing) { browserAction('external'); setMenuOpen(false) } }}>Open in default browser</li>
              <li role="menuitem" aria-disabled={!browsing} className={browsing ? '' : 'disabled'} onClick={() => { if (browsing) { browserAction('close'); setMenuOpen(false) } }}>Close browser</li>
              <li role="menuitem" onClick={() => { onNavigate('#/new'); setMenuOpen(false) }}>New chat</li>
              <li role="menuitem" onClick={() => { onNavigate('#/settings/general-settings'); setMenuOpen(false) }}>Settings</li>
            </ul>
          )}
        </div>
      </form>
      {error && <p className="cx-newtab-error" role="alert">{error}</p>}

      {deviceOpen ? (
        <div className="cx-card cx-newtab-stub" role="region" aria-label="Device">
          <h2 className="cx-section-title">Device</h2>
          <p className="cx-empty">No devices connected. Device pairing is not available in this build yet.</p>
          <button type="button" className="cx-link" onClick={() => setDeviceOpen(false)}>Back to new tab</button>
        </div>
      ) : (
        <>
          <section className="cx-newtab-section">
            <h2 className="cx-section-title">Tools</h2>
            <div className="cx-tool-grid" role="list">
              {NEW_TAB_TOOLS.map((tool) => (
                <button key={tool.id} type="button" role="listitem" className="cx-tool-tile" onClick={() => runTool(tool)}>
                  <span className="cx-tool-label">{tool.label}</span>
                  <span className="cx-tool-hint cx-muted">{tool.hint}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="cx-newtab-section">
            <h2 className="cx-section-title">Suggested</h2>
            <div className="cx-suggest-row">
              {threads.map((t) => (
                <button key={t.id} type="button" className="cx-chip" onClick={() => onNavigate(`#/local/${encodeURIComponent(t.id)}`)}>{threadTitle(t)}</button>
              ))}
              {projects.slice(0, 4).map((p) => (
                <button key={p.path} type="button" className="cx-chip" onClick={() => openProject(p.path)}>{p.name}</button>
              ))}
              {!threads.length && !projects.length && <span className="cx-muted">No recent projects or chats yet.</span>}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
