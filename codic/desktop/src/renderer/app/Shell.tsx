import { ProjectCard } from './topmenu/ProjectCard'
import { UsagePage } from './settings/SpecialPages'
import { useBrowserTabs } from './tabs/useBrowserTabs'
import { preferredEditor } from './topmenu/topMenuModel'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { LoginScreen } from './screens/LoginScreen'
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
import { DraftContext, DraftStore } from './composer/draftState'
import { activateByIndex, activateTab, browseBesideChat, isChatTab, closeOtherTabs, closeTab, closeTabsToRight, initialTabs, navigateActive, openTab, reopenClosedTab, retitle, splitRight, stepTab, unsplit, type TabsState } from './tabs/tabsModel'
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
export function Shell({ route, petDraft, onDraftPlaced }: { route: Route; petDraft?:{text:string}|null; onDraftPlaced?():void }) {
  const settings = useDesktopSettings()
  const width = useWidth()
  const state = useThreadState()
  const conn = useAppServerState()
  const [sidebarOpen, setSidebarOpen] = useState(() => settings['sidebar-collapsed'] !== true && width >= 960)
  const [details,setDetails] = useState<boolean | null>(null)
  const [panelOpen, setPanelOpen] = useState(() => settings['side-panel-open'] === true || settings['default-workspace-full-view'] === true)
  const [tab, setTab] = useState<PanelTab>((settings['side-panel-tab'] as PanelTab) ?? 'review')
  const [sidebarW, setSidebarW] = useState(Number(settings['sidebar-width']) || 280)
  const [panelW, setPanelW] = useState(Number(settings['side-panel-width']) || 460)
  useEffect(() => {
    if (!settingsClient.loaded) return
    setSidebarW(Number(settings['sidebar-width']) || 280)
    setPanelW(Number(settings['side-panel-width']) || 460)
    setSidebarOpen(settings['sidebar-collapsed'] !== true && width >= 960)
    setPanelOpen(settings['side-panel-open'] === true || settings['default-workspace-full-view'] === true)
  },[settingsClient.loaded])
  const layout = computeLayout({ width, sidebarOpen, panelOpen, sidebarWidth: sidebarW, panelWidth: panelW })

  const threadId = route.name === 'thread' ? route.threadId : null
  const showDetails = !panelOpen && (route.name === 'new' || !!threadId) && (details ?? (route.name === 'new' && layout.threadWidth >= 1000 && width >= 1260))
  const { projects } = useProjects()
  const cwd = threadId ? state.threads[threadId]?.cwd ?? null : null
  const visible = projects.filter(p => !(settings['archived-project-paths'] as string[]).includes(p.path))
  const newChatCwd = visible.find(p => p.path === settings['active-project-path'])?.path ?? visible[0]?.path ?? null
  const projectCwd = threadId ? cwd : newChatCwd
  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  const [tabs, setTabs] = useState<TabsState>(initialTabs)
  const { pages, clear } = useBrowserTabs(tabs, id=>applyTabs(s=>closeTab(s,id)))
  // Keep page captures in memory and only for the lifetime of their destination draft.
  const [draftStore] = useState(()=>new DraftStore())
  const [previews, setPreviews] = useState<Record<string, {hash:string; jpeg:string}>>({})
  useEffect(()=>{
    const drafts = new Map(tabs.tabs.filter(isChatTab).map(t => [t.id, t.hash]))
    const threads = new Set<string>()
    for (const tab of tabs.tabs) {
      const current = parseRoute(tab.hash)
      if (current.name === 'thread') threads.add(current.threadId)
    }
    draftStore.retain(new Set(tabs.tabs.filter(t=>t.hash==='#/new').map(t=>t.id)), threads)
    setPreviews(previous => {
      const stale = Object.keys(previous).filter(id => route.name === 'login' || drafts.get(id)!==previous[id].hash)
      if (!stale.length) return previous
      const next = {...previous}
      for (const id of stale) delete next[id]
      return next
    })
  }, [route.name, tabs.tabs, draftStore])
  const requestedUrl = useRef<{id:string; url:string; model?:string} | null>(null)
  const lastPetDraft = useRef<{text:string} | null>(null)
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
  const applyTabs = (fn: (s: TabsState) => TabsState) => { const updated = fn(tabsRef.current); const next = updated.tabs.length ? updated : openTab(updated, '#/new', 'New chat'); tabsRef.current = next; setTabs(next); goTo(next) }
  useEffect(()=>{
    const open = (event:Event) => {
      const next = openTab(tabsRef.current)
      const detail = (event as CustomEvent<string | {url:string;model:string}>).detail
      requestedUrl.current = {id:next.activeId!,...(typeof detail === 'string' ? {url:detail} : {url:detail.url,model:detail.model})}
      applyTabs(()=>next)
    }
    const activateSource=(event:Event)=>{
      const id=(event as CustomEvent<string>).detail
      if (tabsRef.current.tabs.some(t=>t.id===id && t.hash==='#/new-tab')) applyTabs(s=>activateTab(s,id))
    }
    window.addEventListener('codic-open-url',open)
    window.addEventListener('codic-activate-source',activateSource)
    return ()=>{
      window.removeEventListener('codic-open-url',open)
      window.removeEventListener('codic-activate-source',activateSource)
    }
  },[])
  // Keep the active tab in step with the route, and tab titles in step with thread names.
  useEffect(() => { setTabs(s => {
    const current = s.tabs.find(t=>t.id===s.activeId)
    const hash = route.name === 'new-tab' ? '#/new-tab' : hashNow()
    if (current?.hash === '#/new-tab' && hash !== current.hash && !s.split && !s.tabs.some(t=>t.hash === hash)) return openTab(s,hash,titleFor(route))
    return navigateActive(s,hash,titleFor(route))
  }) }, [route])
  useEffect(()=>{
    if(!petDraft || lastPetDraft.current===petDraft) return
    lastPetDraft.current=petDraft
    const next = openTab(tabsRef.current,'#/new','New chat')
    sessionStorage.setItem(`codic-draft-new:${next.activeId}:${newChatCwd ?? ''}`,petDraft.text)
    applyTabs(()=>next)
    onDraftPlaced?.()
  },[petDraft])
  useEffect(() => { setTabs((s) => s.tabs.reduce((acc, t) => { const r = parseRoute(t.hash); return r.name === 'thread' ? retitle(acc, t.hash, titleFor(r)) : acc }, s)) }, [state.threads])
  // Notification toasts for chats that finish, fail or need input while another screen is open.
  useEffect(() => window.codic?.appServer?.onMessage((m) => {
    if (m.kind === 'notification' && m.method === 'serverRequest/resolved') {
      const requestId = (m.params as { requestId?: string | number } | null)?.requestId
      if (requestId !== undefined) toasts.resolveRequest(requestId)
      return
    }
    const toast = toastForMessage(m, threadId, (id) => { const t = threadStore.get().threads[id]; return t ? threadTitle(t) : 'A chat' }, settingsClient.getSnapshot())
    if (toast) toasts.push(toast)
  }), [threadId])
  useEffect(() => window.codic?.auth.onSignedOut(() => toasts.clear()), [])
  const openFile = (file: string) => {
    setDialog(null)
    if (!projectCwd) return
    void window.codic.project.probeEditors().then((list) => window.codic.project.openInEditor({ workspacePath: projectCwd, editorId: preferredEditor(list,settings['preferred-editor'])?.id ?? 'file-manager', file }))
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
      else if (id === 'switchBranch' && projectCwd) setDialog({type:'gitBranch', cwd:projectCwd})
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
      else if (id === 'openUsage') applyTabs(s => openTab(s, '#/usage', 'Usage'))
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

  const renderRoute = (r: Route, id = tabs.activeId ?? ''): ReactNode => {
    const pairedChat = tabs.tabs.find(t => t.id!==id && tabs.split?.includes(t.id) && isChatTab(t))
    const removePreview = () => setPreviews(previous => {
      const next = {...previous}
      delete next[id]
      return next
    })
    switch (r.name) {
      case 'thread': return <ThreadView key={r.threadId} threadId={r.threadId} browserPreview={previews[id]?.jpeg} onRemovePreview={removePreview} onOpenPanel={openPanel} onSlashNavigate={(x) => { window.location.hash = `#${x}` }} />
      case 'projects': case 'select-workspace': return <ProjectsScreen />
      case 'usage': return <div className="cx-usage-workspace"><UsagePage /></div>
      case 'archive': return <ArchiveScreen />
      case 'skills': return <SkillsScreen />
      case 'plugins': return <PluginsScreen />
      case 'automations': return <AutomationsScreen />
      case 'pull-requests': return <PullRequestsScreen />
      case 'new-tab': return <NewTabScreen key={id} tabId={id} initialModel={requestedUrl.current?.id===id ? requestedUrl.current.model : undefined} initialUrl={requestedUrl.current?.id===id ? requestedUrl.current.url : undefined} onConsumed={()=>{ requestedUrl.current=null }} page={pages[id]} onClear={() => clear(id)} onNavigate={(h) => { window.location.hash = h }} onOpenPanel={openPanel}
        pairedChat={pairedChat?.title} hasPreview={!!pairedChat && !!previews[pairedChat.id]}
        onPreview={jpeg=>{
          const current = tabsRef.current
          if (current.activeId !== id) return
          if (pairedChat && (!current.split?.includes(pairedChat.id) || !current.tabs.some(t=>t.id===pairedChat.id && t.hash===pairedChat.hash))) {
            notify('The destination changed. Capture the page again.', 'error')
            return
          }
          const next = pairedChat ? activateTab(current,pairedChat.id) : openTab(current,'#/new','New chat')
          setPreviews(previous => ({...previous, [next.activeId!]: {hash:pairedChat?.hash ?? '#/new',jpeg}}))
          applyTabs(()=>next)
        }}/>
      case 'login': return <LoginScreen />
      case 'first-run': return <WelcomeFlow />
      default: return <HomeScreen key={id} tabId={id} browserPreview={previews[id]?.jpeg} onRemovePreview={removePreview}/>
    }
  }
  const splitTabs = route.name !== 'first-run' && route.name !== 'login' && tabs.split ? tabs.split.map((id) => tabs.tabs.find((t) => t.id === id)).filter((t) => !!t) : []
  const main: ReactNode = splitTabs.length === 2
    ? <div className="cx-split-panes">{splitTabs.map((t) => {
        const activate = () => { if (t!.id !== tabsRef.current.activeId) applyTabs(s=>activateTab(s,t!.id)) }
        return <section key={t!.id} className="cx-split-pane" data-active={t!.id === tabs.activeId}
          onFocusCapture={activate} onMouseDownCapture={activate}>{renderRoute(parseRoute(t!.hash), t!.id)}</section>
      })}</div>
    : renderRoute(route)
  const sidebar = <Sidebar activeThreadId={threadId} drawer={layout.sidebarDrawer} onClose={() => setSidebarOpen(false)} onNavigate={(h) => { window.location.hash = h }} onDialog={setDialog} />

  return (
    <div className="cx-shell" data-chat-width={String(settings['chat-width'])} data-wrap-code={settings['word-wrap-code']===true} data-surface={route.name} data-mode={layout.mode} data-composer-wrap={layout.composerWraps}>
      <WorkspaceTabs inset={layout.sidebarDocked ? layout.sidebarWidth + 18 : 106} before={<button type="button" className="cx-link" aria-label="Toggle sidebar" aria-expanded={sidebarOpen} onClick={() => { setSidebarOpen(!sidebarOpen); void settingsClient.set({ 'sidebar-collapsed': sidebarOpen }) }}><Icon name="panel" /></button>} after={<>
        {conn !== 'connected' && <span className="cx-badge" title="Agent service status">{conn}</span>}
        {tabs.split ? <button type="button" className="cx-link" aria-label="Exit split view" title="Exit split view" onClick={()=>applyTabs(unsplit)}><Icon name="close"/></button>
          : (route.name === 'new' || threadId) && <button type="button" className="cx-link" aria-label="Browse beside chat" title="Browse beside chat" onClick={()=>{setPanelOpen(false);applyTabs(browseBesideChat)}}><Icon name="globe"/></button>}
        {(route.name === 'new' || threadId) && <button type="button" className="cx-link" aria-label="Project details" title="Project details" aria-pressed={showDetails} onClick={() => { setDetails(!showDetails); setPanelOpen(false) }}><Icon name="file"/></button>}
        <TopMenu cwd={projectCwd} notify={notify} onNewThread={() => { window.location.hash = '#/new' }} onAddAction={() => projectCwd && setDialog({ type: 'action', cwd: projectCwd })} onEditAction={(a) => projectCwd && setDialog({ type: 'action', cwd: projectCwd, editing: a })} onIconDialog={() => projectCwd && setDialog({ type: 'icon', cwd: projectCwd })} onSchedule={() => projectCwd && setDialog({ type: 'schedule', cwd: projectCwd })} onCommit={() => projectCwd && setDialog({ type: 'gitCommit', cwd: projectCwd })} onBranch={() => projectCwd && setDialog({ type: 'gitBranch', cwd: projectCwd })} />
        <button type="button" className="cx-link" aria-pressed={panelOpen} aria-label="Toggle thread details panel" title="Toggle thread details panel" onClick={() => togglePanel()}><Icon name="panel" /></button>
      </>} state={{ ...tabs, tabs: tabs.tabs.map(t => pages[t.id]?.title ? { ...t, title: pages[t.id].title } : t) }} onBack={() => window.history.back()} onForward={() => window.history.forward()} actions={{ activate: (id) => applyTabs((s) => activateTab(s,id)), close: (id) => applyTabs((s) => closeTab(s, id)), closeOthers: (id) => applyTabs((s) => closeOtherTabs(s, id)), closeRight: (id) => applyTabs((s) => closeTabsToRight(s, id)), open: () => applyTabs((s) => openTab(s)), reopen: () => applyTabs(reopenClosedTab), split: () => applyTabs(splitRight), unsplit: () => applyTabs(unsplit) }} />
      <div className="cx-shell-row">
        {layout.sidebarDocked && <div className="cx-shell-side" style={{ width: layout.sidebarWidth }}>{sidebar}</div>}
        {layout.sidebarDocked && <Splitter label="Resize sidebar" onDrag={(dx) => setSidebarW((w) => { const n = Math.min(520, Math.max(200, w + dx)); void settingsClient.set({ 'sidebar-width': Math.round(n) }); return n })} />}
        <main className="cx-shell-main" style={{ width: layout.threadWidth }}><ErrorBoundary><DraftContext.Provider value={draftStore}>{main}</DraftContext.Provider></ErrorBoundary>
          {showDetails && !tabs.split && <ProjectCard key={projectCwd ?? ''} cwd={projectCwd} title={titleFor(route)} threadId={threadId} usage={threadId ? state.usage[threadId] : undefined} running={!!threadId && !!state.activeTurn[threadId]} onClose={()=>setDetails(false)} notify={notify} onCommit={()=>projectCwd && setDialog({type:'gitCommit',cwd:projectCwd})} />}
        </main>
        {layout.panelDocked && <Splitter label="Resize panel" onDrag={(dx) => setPanelW((w) => { const n = Math.min(900, Math.max(280, w - dx)); void settingsClient.set({ 'side-panel-width': Math.round(n) }); return n })} />}
        {layout.panelDocked && <div className="cx-shell-panel" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={projectCwd} /></div>}
      </div>
      {layout.sidebarDrawer && <div className="cx-drawer-backdrop" onClick={() => setSidebarOpen(false)}><div className="cx-drawer" style={{ width: layout.sidebarWidth }} onClick={(e) => e.stopPropagation()}>{sidebar}</div></div>}
      {layout.panelOverlay && <div className="cx-panel-overlay" style={{ width: layout.panelWidth }}><WorkspacePanel tab={tab} onTab={openPanel} onClose={() => togglePanel()} threadId={threadId} cwd={projectCwd} /></div>}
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
