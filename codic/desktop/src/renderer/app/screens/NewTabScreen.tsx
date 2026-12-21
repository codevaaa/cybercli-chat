import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { usePopup } from '../usePopup'
import type { PanelTab } from '../panels/WorkspacePanel'
import { useAppServerQuery } from '../appServerClient'
import { threadTitle, toMs, type Thread } from '../protocol'
import { Devices } from '../account/AccountControls'
import { Icon } from '../Icon'
import type { BrowserState } from '../../../shared/contracts'
import { BrandMark } from '../BrandMark'
import { BrowserGuide } from './BrowserGuide'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { useProjects } from './Screens'
import { NEW_TAB_TOOLS, type NewTabTool, normalizeOmniboxInput } from './newTabLogic'

export interface NewTabScreenProps {
  initialModel?: string
  initialUrl?: string
  onConsumed?(): void
  onPreview?(jpeg: string): void
  pairedChat?: string
  hasPreview?: boolean
  tabId?: string
  page?: BrowserState
  onClear?(): void
  onNavigate(hash: string): void
  onOpenPanel(panel: PanelTab): void
}

export function NewTabScreen({ initialModel, initialUrl, onConsumed, onPreview, pairedChat, hasPreview, tabId, page, onClear, onNavigate, onOpenPanel }: NewTabScreenProps) {
  const [capturing, setCapturing] = useState(false)
  const preview = async () => {
    if (!tabId || capturing || !onPreview) return
    setCapturing(true)
    try {
      const jpeg = await window.codic.window.browserTab(tabId, {type:'capture'})
      if (jpeg) onPreview(jpeg)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setCapturing(false) }
  }
  const [input, setInput] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [deviceOpen, setDeviceOpen] = useState(false)
  const [guideModel] = useState(initialModel || String(settingsClient.getSnapshot()['default-chat-model'] || 'auto'))
  const [guideOpen,setGuideOpen] = useState(!!initialModel)
  const settings = useDesktopSettings()
  const [choice,setChoice]=useState<string>()
  const profiles=settings['browser-profiles'] as Record<string,string>
  const requested=choice??String(settings['browser-profile'])
  const profile=page?.profile??(requested==='default'||profiles[requested]?requested:'private')
  const profileLabel=profile==='default'?'Default':profile==='private'?'Private':profiles[profile]??'Removed profile'
  const [opening, setOpening] = useState(false)
  const browsing = opening || !!page
  const viewport = useRef<HTMLDivElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const zoom = Number(settings['browser-zoom']) || 100
  useEffect(() => {
    if (page?.url) setInput(page.url)
  }, [page?.url])
  useLayoutEffect(() => {
    const target = viewport.current
    if (!target || !tabId || !browsing) return
    const api = window.codic.window
    let previous = ''
    const update = () => {
      const { x,y,width,height } = target.getBoundingClientRect()
      // The classic workbench can keep a first-run dialog mounted under display:none.
      // Only overlays with a rendered box should obscure the native browser view.
      const blocked = !width || !height || target.closest('.cx-shell-host[data-hidden=true]') ||
        Array.from(document.querySelectorAll('[role=dialog],[role=alertdialog],.cx-overlay,.cx-popover,.cx-drawer-backdrop,.cx-panel-overlay,.cx-palette'))
          .some(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden')
      const rect: [number,number,number,number] | null = blocked ? null : [x,y,width,height]
      const key = JSON.stringify(rect)
      if (key === previous) return
      previous = key
      void api.browserTab(tabId, {type: 'bounds', rect, zoom}).catch(() => {})
    }
    const resize = new ResizeObserver(update)
    const overlays = new MutationObserver(update)
    resize.observe(target)
    overlays.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-hidden','style','class','hidden','open']})
    window.addEventListener('resize', update)
    update()
    return () => {
      resize.disconnect(); overlays.disconnect(); window.removeEventListener('resize', update)
      void api.browserTab(tabId, {type: 'bounds', rect: null, zoom}).catch(() => {})
    }
  }, [tabId, browsing, zoom])
  const [error, setError] = useState<string | null>(null)
  const { projects } = useProjects()
  const recent = useAppServerQuery<{ data: Thread[] }>('thread/list', { limit: 6 })
  const threads = [...(recent.data?.data ?? [])].sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt)).slice(0, 6)

  const popup = usePopup(menuOpen, () => setMenuOpen(false), 'below-end')

  const openBrowser = (url: string) => {
    const api = window.codic?.window
    if (!api) { setError('In-app browsing is unavailable in this build.'); return }
    setError(null)
    void (tabId ? api.browserTab(tabId, {type: 'navigate', url, private: profile === 'private',profile}) : api.openBrowser(url)).then(() => { setOpening(true); setInput(url); address.current?.blur() }).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }
  useEffect(() => {
    if (initialUrl) { onConsumed?.(); openBrowser(initialUrl) }
  }, [initialUrl])
  const browserAction = (action: 'back' | 'forward' | 'reload' | 'external' | 'close') => {
    const api = window.codic?.window
    if (!api) return
    void (tabId ? api.browserTab(tabId, {type: action}) : api.browserAction(action)).then(() => {
      if (action === 'close') { setOpening(false); setInput(''); setError(null); setChoice(undefined); setGuideOpen(false); onClear?.() }
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const result = normalizeOmniboxInput(input)
    if (!result) return
    openBrowser(result.url)
  }
  const runTool = (tool: NewTabTool) => {
    if (tool.target.kind === 'route') onNavigate(tool.target.hash)
    else if (tool.target.kind === 'panel') onOpenPanel(tool.target.panel)
    else setDeviceOpen(true)
  }
  const openProject = (path: string) => {
    const ws = window.codic?.workspace
    if (!ws) { onNavigate('#/projects'); return }
    void ws.selectSaved(path).then(() => settingsClient.set({ 'active-project-path': path })).then(() => onNavigate('#/new')).catch(() => onNavigate('#/projects'))
  }

  return (
    <div className="cx-newtab" data-browser={tabId}>
      <form className="cx-omnibox" role="search" onSubmit={submit}>
        <div className="cx-browser-nav">
        <button type="button" className="cx-link" aria-label="Back" disabled={page ? !page.back : !browsing} onClick={() => browserAction('back')}><Icon name="back" /></button>
        <button type="button" className="cx-link" aria-label="Forward" disabled={page ? !page.forward : !browsing} onClick={() => browserAction('forward')}><Icon name="forward" /></button>
        <button type="button" className="cx-link" aria-label="Reload" disabled={!browsing} onClick={() => browserAction('reload')}><Icon name="refresh" /></button>
        </div>
        <input className="cx-input cx-omnibox-input" type="text" aria-label="Address" ref={address} autoFocus={!page} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Escape') { setInput(page?.url ?? ''); e.currentTarget.blur() } }} placeholder="Search or enter a URL" value={input} onChange={(e) => setInput(e.target.value)} />
        {tabId && (!browsing ? <select className="cx-select cx-browser-session" aria-label="Profile for this tab" value={profile} onChange={e=>setChoice(e.target.value)}>
          <option value="default">Default</option>
          {Object.entries(profiles).map(([id,name])=><option key={id} value={id}>{name}</option>)}
          <option value="private">Private</option>
        </select> : profile!=='default' && <button type="button" className="cx-button cx-browser-session" aria-label={'Browser profile '+profileLabel}
          title={profileLabel+' · Change profiles in a new tab'} onClick={()=>onNavigate('#/settings/integrations')}>{profileLabel}</button>)}
        {browsing && onPreview && <button className="cx-button cx-attach-view" type="button" disabled={capturing || hasPreview || !!page?.loading || !!page?.error}
          aria-label={pairedChat ? 'Attach view to paired chat' : 'Attach view to chat'}
          title={hasPreview ? 'Remove the previous screenshot or send the draft first' : 'Attach the visible area to '+(pairedChat || 'a new chat draft')}
          onClick={()=>void preview()}><Icon name={hasPreview?'checkCircle':'paperclip'}/><span>{hasPreview?'Attached':pairedChat?'Attach view':'Attach view to chat'}</span></button>}
        {browsing && tabId && <button type="button" className="cx-button cx-attach-view" aria-label="Ask about this page" title="Ask about this page" aria-expanded={guideOpen} onClick={()=>setGuideOpen(v=>!v)}>
          <Icon name="spark"/><span>Ask</span>
        </button>}
        <div className="cx-menu-anchor" {...popup}>
          <button type="button" className="cx-link" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>&hellip;</button>
          {menuOpen && (
            <ul className="cx-popover cx-newtab-menu" role="menu" aria-label="Browser actions">
              <li role="menuitem" tabIndex={-1} aria-disabled={!browsing} className={browsing ? '' : 'disabled'} onClick={() => { if (browsing) { browserAction('external'); setMenuOpen(false) } }}>Open in default browser</li>
              <li role="menuitem" tabIndex={-1} aria-disabled={!browsing} className={browsing ? '' : 'disabled'} onClick={() => { if (browsing) { browserAction('close'); setMenuOpen(false) } }}>Close browser</li>
              <li role="menuitem" tabIndex={-1} onClick={() => { onNavigate('#/new'); setMenuOpen(false) }}>New chat</li>
              <li role="menuitem" tabIndex={-1} onClick={() => { onNavigate('#/settings/integrations'); setMenuOpen(false) }}>Browser settings</li>
            </ul>
          )}
        </div>
      </form>
      {(error || page?.error) && <p className="cx-newtab-error" role="alert">{error || page?.error}</p>}
      {page?.loading && <progress className="cx-loading-line" aria-label="Loading page" />}
      {browsing && guideOpen && tabId && <BrowserGuide model={guideModel} id={tabId} page={page} onClose={()=>setGuideOpen(false)}/>}

      {browsing ? <div ref={viewport} className="cx-browser-viewport" data-size={String(settings['browser-viewport'])} /> : deviceOpen ? (
        <div className="cx-card cx-newtab-stub" role="region" aria-label="Device">
          <h2 className="cx-section-title">Device</h2>
          <Devices />
          <button type="button" className="cx-link" onClick={() => setDeviceOpen(false)}>Back to new tab</button>
        </div>
      ) : (
        <>
          <section className="cx-newtab-section">
            <h2 className="cx-section-title">Tools</h2>
            <div className="cx-tool-grid" role="list">
              {NEW_TAB_TOOLS.map((tool, index) => (
                <button key={tool.id} type="button" role="listitem" className="cx-tool-tile" title={tool.hint} onClick={() => runTool(tool)}>
                  <Icon name={['folder', 'compose', 'terminal', 'file', 'branch', 'window'][index]} size={21} />
                  <span className="cx-tool-label">{tool.label}</span>

                </button>
              ))}
            </div>
          </section>

          <section className="cx-newtab-section">
            <h2 className="cx-section-title">Suggested</h2>
            <button className="cx-suggest-main" type="button" onClick={() => openBrowser('https://cybermindcli.info/help')}><BrandMark decorative size="small" />Codic</button>
            <div className="cx-suggest-row">
              {threads.map((t) => (
                <button key={t.id} type="button" className="cx-chip" onClick={() => onNavigate(`#/local/${encodeURIComponent(t.id)}`)}>{threadTitle(t)}</button>
              ))}
              {projects.slice(0, 4).map((p) => (
                <button key={p.path} type="button" className="cx-chip" onClick={() => openProject(p.path)}>{p.name}</button>
              ))}

            </div>
          </section>
        </>
      )}
    </div>
  )
}
