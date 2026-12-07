import { useEffect, useRef, useState, type ReactNode } from 'react'
import { computeLayout } from '../../shared/layout'
import { COMMAND_EVENT } from './commandEvents'
import { WorkspacePanel, type PanelTab } from './panels/WorkspacePanel'
import type { Route } from './router'
import { ArchiveScreen, AutomationsScreen, HomeScreen, PluginsScreen, ProjectsScreen, SkillsScreen, useProjects } from './screens/Screens'
import { PullRequestsScreen } from './screens/PullRequestsScreen'
import { NewTabScreen } from './screens/NewTabScreen'
import { WelcomeFlow } from './welcome/WelcomeFlow'
import { ErrorBoundary } from './ErrorBoundary'
import { ToastHost } from './toasts/ToastHost'
import { toasts } from './toasts/toastStore'
import { toastForMessage } from './toasts/toastRules'
import { TopMenu } from './topmenu/TopMenu'
import { WorkspaceTabs } from './tabs/WorkspaceTabs'
import { activateByIndex, closeOtherTabs, closeTab, closeTabsToRight, initialTabs, navigateActive, openTab, reopenClosedTab, retitle, splitRight, stepTab, unsplit, type TabsState } from './tabs/tabsModel'
import { ConfirmDialog, Dialog } from './dialogs/Dialog'
import { FilePicker, ProjectSearchDialog } from './dialogs/PickerDialogs'
import { LinkPullRequestDialog, ProjectActionDialog, ProjectIconDialog, ScheduledTaskDialog } from './dialogs/FormDialogs'
import { BranchDialog, CommitDialog } from './dialogs/GitDialogs'
import { DownloadsDialog } from './dialogs/DownloadsDialog'
import type { DialogRequest } from './dialogs/dialogTypes'
import { interrupt, send, threadActions } from './session'
import { parseRoute } from './router'
import { threadTitle } from './protocol'
import { settingsClient, useDesktopSettings } from './settingsClient'
import { Sidebar } from './sidebar/Sidebar'
import { ThreadView } from './thread/ThreadView'
import { threadStore, useThreadState } from './threadStore'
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
  const { projects } = useProjects()
  const cwd = threadId ? state.threads[threadId]?.cwd ?? null : null
  const projectCwd = cwd ?? projects[0]?.path ?? null
  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  const [tabs, setTabs] = useState<TabsState>(initialTabs)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const notify = (msg: string, kind: 'info' | 'error' = 'info') => { toasts.push({ kind, title: msg }) }
  const hashNow = () => window.location.hash || '#/'
  const titleFor = (r: Route): string => {
    if (r.name === 'thread') { const t = state.threads[r.threadId]; return t ? threadTitle(t) : 'Chat' }
    if (r.name === 'home' || r.name === 'new') return 'New chat'
    if (r.name === 'new-tab') return 'New tab'
    return r.name === 'pull-requests' ? 'Pull requests' : `${r.name.charAt(0).toUpperCase()}${r.name.slice(1)}`.replace('-', ' ')
  }
  const goTo = (s: TabsState) => { const t = s.tabs.find((x) => x.id === s.activeId); const target = t?.hash ?? '#/new'; if (target !== hashNow()) window.location.hash = target }
  const applyTabs = (fn: (s: TabsState) => TabsState) => { const next = fn(tabsRef.current); tabsRef.current = next; setTabs(next); goTo(next) }
  // Keep the active tab in step with the route, and tab titles in step with thread names.
  useEffect(() => { setTabs((s) => navigateActive(s, hashNow(), titleFor(route))) }, [route])
  useEffect(() => { setTabs((s) => s.tabs.reduce((acc, t) => { const r = parseRoute(t.hash); return r.name === 'thread' ? retitle(acc, t.hash, titleFor(r)) : acc }, s)) }, [state.threads])
  // Notification toasts for chats that finish, fail or need input while another screen is open.
  useEffect(() => window.codic?.appServer?.onMessage((m) => {
    const toast = toastForMessage(m, threadId, (id) => { const t = threadStore.get().threads[id]; return t ? threadTitle(t) : 'A chat' })
    if (toast) toasts.push(toast)
  }), [threadId])
  const openFile = (file: string) => {
    setDialog(null)
    if (!projectCwd) return
    void window.codic.project.probeEditors().then((list) => window.codic.project.openInEditor({ workspacePath: projectCwd, editorId: list[0]?.id ?? 'file-manager', file }))
      .catch((e) => notify(e instanceof Error ? e.message : String(e), 'error'))
  }
  const confirmAction = async (d: DialogRequest) => {
    setDialog(null)
    try {
      if (d.type === 'deleteThread') { await threadActions.remove(d.threadId); if (threadId === d.threadId) window.location.hash = '#/new' }
      else if (d.type === 'unpinThread') { const ids = (settings['pinned-thread-ids'] as string[]) ?? []; await settingsClient.set({ 'pinned-thread-ids': ids.filter((x) => x !== d.threadId) }) }
      else if (d.type === 'stopAndArchive') { await interrupt(d.threadId); await threadActions.archive(d.threadId); if (threadId === d.threadId) window.location.hash = '#/new' }
      else if (d.type === 'summarize') {
        const fork = await threadActions.fork(d.threadId)
        window.location.hash = `#/local/${encodeURIComponent(fork.id)}`
        await send(fork.id, [{ type: 'text', text: 'Summarize this conversation so far in a short brief: the goal, what was done, what is left. Then wait for my next instruction.' }], {}, 'steer')
      }
    } catch (e) { notify(e instanceof Error ? e.message : String(e), 'error') }
  }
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
      else if (id === 'filePicker') setDialog({ type: 'filePicker' })
      else if (id === 'projectSearch') setDialog({ type: 'projectSearch' })
      else if (id === 'openDownloads') setDialog({ type: 'downloads' })
      else if (id === 'openPullRequests') window.location.hash = '#/pull-requests'
      else if (id === 'openUsage') window.location.hash = '#/settings/usage'
      else if (id === 'buyCredits') void window.codic.app.openWebsite('/pricing')
      else if (id === 'newTab') applyTabs((s) => openTab(s))
      else if (id === 'closeTab' && tabsRef.current.activeId) applyTabs((s) => closeTab(s, s.activeId as string))
      else if (id === 'closeOtherTabs' && tabsRef.current.activeId) applyTabs((s) => closeOtherTabs(s, s.activeId as string))
      else if (id === 'closeTabsToRight' && tabsRef.current.activeId) applyTabs((s) => closeTabsToRight(s, s.activeId as string))
      else if (id === 'reopenClosedTab') applyTabs(reopenClosedTab)
      else if (id === 'nextTab') applyTabs((s) => stepTab(s, 1))
      else if (id === 'previousTab') applyTabs((s) => stepTab(s, -1))
      else if (id === 'splitTabRight') applyTabs(splitRight)
      else if (id === 'unsplitTabs') applyTabs(unsplit)
      else if (id === 'logOut') { /* handled by AppRoot */ }
      else if (/^thread[1-9]$/.test(id) && settings['primary-number-shortcut-target'] !== 'sidebar') applyTabs((s) => activateByIndex(s, Number(id.slice(6)) - 1))
    }
    window.addEventListener(COMMAND_EVENT, on)
    return () => window.removeEventListener(COMMAND_EVENT, on)
  })

  const renderRoute = (r: Route): ReactNode => {
    switch (r.name) {
      case 'thread': return <ThreadView key={r.threadId} threadId={r.threadId} onOpenPanel={openPanel} onSlashNavigate={(x) => { window.location.hash = `#${x}` }} />
      case 'projects': case 'select-workspace': return <ProjectsScreen />
      case 'archive': return <ArchiveScreen />
      case 'skills': return <SkillsScreen />
      case 'plugins': return <PluginsScreen />
      case 'automations': return <AutomationsScreen />
      case 'pull-requests': return <PullRequestsScreen />
      case 'new-tab': return <NewTabScreen onNavigate={(h) => { window.location.hash = h }} onOpenPanel={openPanel} />
      case 'first-run': return <WelcomeFlow />
      default: return <HomeScreen />
    }
  }
  const splitTabs = tabs.split ? tabs.split.map((id) => tabs.tabs.find((t) => t.id === id)).filter((t) => !!t) : []
  const main: ReactNode = splitTabs.length === 2
    ? <div className="cx-split-panes">{splitTabs.map((t) => <section key={t!.id} className="cx-split-pane" data-active={t!.id === tabs.activeId} onMouseDown={() => { if (t!.id !== tabs.activeId) applyTabs((s) => ({ ...s, activeId: t!.id })) }}>{renderRoute(t!.id === tabs.activeId ? route : parseRoute(t!.hash))}</section>)}</div>
    : renderRoute(route)
  const sidebar = <Sidebar activeThreadId={threadId} drawer={layout.sidebarDrawer} onClose={() => setSidebarOpen(false)} onNavigate={(h) => { window.location.hash = h }} onDialog={setDialog} />

  return (
    <div className="cx-shell" data-mode={layout.mode} data-composer-wrap={layout.composerWraps}>
      <div className="cx-shell-bar">
        <button type="button" className="cx-link" aria-label="Toggle sidebar" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen((o) => !o)}>&#9776;</button>
        {conn !== 'connected' && <span className="cx-badge" title="Agent service status">Agent service: {conn}</span>}
        <span className="cx-shell-spacer" />
        <TopMenu cwd={projectCwd} notify={notify} onNewThread={() => { window.location.hash = '#/new' }} onAddAction={() => projectCwd && setDialog({ type: 'action', cwd: projectCwd })} onEditAction={(a) => projectCwd && setDialog({ type: 'action', cwd: projectCwd, editing: a })} onIconDialog={() => projectCwd && setDialog({ type: 'icon', cwd: projectCwd })} onSchedule={() => projectCwd && setDialog({ type: 'schedule', cwd: projectCwd })} onCommit={() => projectCwd && setDialog({ type: 'gitCommit', cwd: projectCwd })} onBranch={() => projectCwd && setDialog({ type: 'gitBranch', cwd: projectCwd })} />
        <button type="button" className="cx-link" aria-pressed={panelOpen} onClick={() => togglePanel()}>Panel</button>
      </div>
      <WorkspaceTabs state={tabs} onBack={() => window.history.back()} onForward={() => window.history.forward()} actions={{ activate: (id) => applyTabs((s) => ({ ...s, activeId: id })), close: (id) => applyTabs((s) => closeTab(s, id)), closeOthers: (id) => applyTabs((s) => closeOtherTabs(s, id)), closeRight: (id) => applyTabs((s) => closeTabsToRight(s, id)), open: () => applyTabs((s) => openTab(s)), reopen: () => applyTabs(reopenClosedTab), split: () => applyTabs(splitRight), unsplit: () => applyTabs(unsplit) }} />
      <div className="cx-shell-row">
        {layout.sidebarDocked && <div className="cx-shell-side" style={{ width: layout.sidebarWidth }}>{sidebar}</div>}
        {layout.sidebarDocked && <Splitter label="Resize sidebar" onDrag={(dx) => setSidebarW((w) => { const n = Math.min(520, Math.max(200, w + dx)); void settingsClient.set({ 'sidebar-width': Math.round(n) }); return n })} />}
        <main className="cx-shell-main" style={{ width: layout.threadWidth }}><ErrorBoundary>{main}</ErrorBoundary></main>
        {layout.panelDocked && <Splitter label="Resize panel" onDrag={(dx) => setPanelW((w) => { const n = Math.min(900, Math.max(280, w - dx)); void settingsClient.set({ 'side-panel-width': Math.round(n) }); return n })} />}
        {layout.panelDocked && <div className="cx-shell-panel" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={cwd} /></div>}
      </div>
      {layout.sidebarDrawer && <div className="cx-drawer-backdrop" onClick={() => setSidebarOpen(false)}><div className="cx-drawer" style={{ width: layout.sidebarWidth }} onClick={(e) => e.stopPropagation()}>{sidebar}</div></div>}
      {layout.panelOverlay && <div className="cx-panel-overlay" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={cwd} /></div>}
      <ToastHost />
      {dialog && (dialog.type === 'deleteThread' || dialog.type === 'unpinThread' || dialog.type === 'stopAndArchive' || dialog.type === 'summarize') && <ConfirmDialog id={dialog.type} onCancel={() => setDialog(null)} onConfirm={() => void confirmAction(dialog)} />}
      {dialog?.type === 'linkPr' && <LinkPullRequestDialog threadId={dialog.threadId} onClose={() => setDialog(null)} />}
      {dialog?.type === 'filePicker' && <FilePicker cwd={projectCwd} onPick={openFile} onClose={() => setDialog(null)} />}
      {dialog?.type === 'projectSearch' && <ProjectSearchDialog cwd={projectCwd} onPick={openFile} onClose={() => setDialog(null)} />}
      {dialog?.type === 'downloads' && <DownloadsDialog onClose={() => setDialog(null)} />}
      {dialog?.type === 'action' && <ProjectActionDialog cwd={dialog.cwd} editing={dialog.editing} onClose={() => setDialog(null)} />}
      {dialog?.type === 'icon' && <ProjectIconDialog cwd={dialog.cwd} onClose={() => setDialog(null)} />}
      {dialog?.type === 'schedule' && <ScheduledTaskDialog cwd={dialog.cwd} onClose={() => setDialog(null)} onSaved={() => notify('Scheduled task created.')} />}
      {dialog?.type === 'gitCommit' && <CommitDialog cwd={dialog.cwd} notify={notify} onClose={() => setDialog(null)} />}
      {dialog?.type === 'gitBranch' && <BranchDialog cwd={dialog.cwd} notify={notify} onClose={() => setDialog(null)} />}
    </div>
  )
}
