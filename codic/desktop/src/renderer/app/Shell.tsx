import { useEffect, useState, type ReactNode } from 'react'
import { computeLayout } from '../../shared/layout'
import { COMMAND_EVENT } from './commandEvents'
import { WorkspacePanel, type PanelTab } from './panels/WorkspacePanel'
import type { Route } from './router'
import { ArchiveScreen, AutomationsScreen, FirstRunScreen, HomeScreen, PluginsScreen, ProjectsScreen, SkillsScreen } from './screens/Screens'
import { settingsClient, useDesktopSettings } from './settingsClient'
import { Sidebar } from './sidebar/Sidebar'
import { ThreadView } from './thread/ThreadView'
import { useThreadState } from './threadStore'
import { useAppServerState } from './appServerClient'

function useWidth(): number {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on) }, [])
  return w
}

function Splitter({ onDrag, label }: { onDrag(dx: number): void; label: string }) {
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} className="cx-splitter"
      onKeyDown={(e) => { if (e.key === 'ArrowLeft') onDrag(-16); else if (e.key === 'ArrowRight') onDrag(16) }}
      onPointerDown={(e) => {
        const start = e.clientX
        let last = start
        const move = (ev: PointerEvent) => { onDrag(ev.clientX - last); last = ev.clientX }
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }} />
  )
}

/** Codex-style layout: sidebar, main column and workspace panel, responsive per shared/layout.ts. */
export function Shell({ route }: { route: Route }) {
  const settings = useDesktopSettings()
  const width = useWidth()
  const state = useThreadState()
  const conn = useAppServerState()
  const [sidebarOpen, setSidebarOpen] = useState(() => settings['sidebar-collapsed'] !== true && width >= 960)
  const [panelOpen, setPanelOpen] = useState(() => settings['side-panel-open'] === true || settings['default-workspace-full-view'] === true)
  const [tab, setTab] = useState<PanelTab>((settings['side-panel-tab'] as PanelTab) ?? 'review')
  const [sidebarW, setSidebarW] = useState(Number(settings['sidebar-width']) || 280)
  const [panelW, setPanelW] = useState(Number(settings['side-panel-width']) || 460)
  const layout = computeLayout({ width, sidebarOpen, panelOpen, sidebarWidth: sidebarW, panelWidth: panelW })

  const threadId = route.name === 'thread' ? route.threadId : null
  const cwd = threadId ? state.threads[threadId]?.cwd ?? null : null

  const openPanel = (t: PanelTab) => { setTab(t); setPanelOpen(true); void settingsClient.set({ 'side-panel-open': true, 'side-panel-tab': t }) }
  const togglePanel = (t?: PanelTab) => {
    if (t && (!panelOpen || tab !== t)) { openPanel(t); return }
    setPanelOpen((o) => { void settingsClient.set({ 'side-panel-open': !o }); return !o })
  }

  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (id === 'toggleSidebar') setSidebarOpen((o) => { void settingsClient.set({ 'sidebar-collapsed': o }); return !o })
      else if (id === 'toggleSidePanel' || id === 'toggleReviewTab') togglePanel('review')
      else if (id === 'openReviewTab') openPanel('review')
      else if (id === 'toggleTerminal') togglePanel('terminal')
      else if (id === 'toggleFileTreePanel') togglePanel('files')
      else if (id === 'newTask' || id === 'newProjectlessTask') window.location.hash = '#/new'
      else if (id === 'manageTasks') window.location.hash = '#/automations'
      else if (id === 'openFolder' || id === 'newProject') window.location.hash = '#/projects'
    }
    window.addEventListener(COMMAND_EVENT, on)
    return () => window.removeEventListener(COMMAND_EVENT, on)
  })

  let main: ReactNode
  switch (route.name) {
    case 'thread': main = <ThreadView key={route.threadId} threadId={route.threadId} onOpenPanel={openPanel} onSlashNavigate={(r) => { window.location.hash = `#${r}` }} />; break
    case 'projects': case 'select-workspace': main = <ProjectsScreen />; break
    case 'archive': main = <ArchiveScreen />; break
    case 'skills': main = <SkillsScreen />; break
    case 'plugins': main = <PluginsScreen />; break
    case 'automations': main = <AutomationsScreen />; break
    case 'first-run': main = <FirstRunScreen />; break
    default: main = <HomeScreen />
  }

  const sidebar = <Sidebar activeThreadId={threadId} drawer={layout.sidebarDrawer} onClose={() => setSidebarOpen(false)} onNavigate={(h) => { window.location.hash = h }} />

  return (
    <div className="cx-shell" data-mode={layout.mode} data-composer-wrap={layout.composerWraps}>
      <div className="cx-shell-bar">
        <button type="button" className="cx-link" aria-label="Toggle sidebar" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen((o) => !o)}>&#9776;</button>
        {conn !== 'connected' && <span className="cx-badge" title="Agent service status">Agent service: {conn}</span>}
        <span className="cx-shell-spacer" />
        <button type="button" className="cx-link" aria-pressed={panelOpen} onClick={() => togglePanel()}>Panel</button>
      </div>
      <div className="cx-shell-row">
        {layout.sidebarDocked && <div className="cx-shell-side" style={{ width: layout.sidebarWidth }}>{sidebar}</div>}
        {layout.sidebarDocked && <Splitter label="Resize sidebar" onDrag={(dx) => setSidebarW((w) => { const n = Math.min(520, Math.max(200, w + dx)); void settingsClient.set({ 'sidebar-width': Math.round(n) }); return n })} />}
        <main className="cx-shell-main" style={{ width: layout.threadWidth }}>{main}</main>
        {layout.panelDocked && <Splitter label="Resize panel" onDrag={(dx) => setPanelW((w) => { const n = Math.min(900, Math.max(280, w - dx)); void settingsClient.set({ 'side-panel-width': Math.round(n) }); return n })} />}
        {layout.panelDocked && <div className="cx-shell-panel" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={cwd} /></div>}
      </div>
      {layout.sidebarDrawer && <div className="cx-drawer-backdrop" onClick={() => setSidebarOpen(false)}><div className="cx-drawer" style={{ width: layout.sidebarWidth }} onClick={(e) => e.stopPropagation()}>{sidebar}</div></div>}
      {layout.panelOverlay && <div className="cx-panel-overlay" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={cwd} /></div>}
    </div>
  )
}
