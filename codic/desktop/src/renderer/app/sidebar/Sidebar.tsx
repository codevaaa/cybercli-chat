import './shortcuts.css'
import { naradUrl } from '../../../shared/narad'
import { projectIconColor } from '../dialogs/dialogLogic'
import { useEffect, useMemo, useState } from 'react'
import { callAppServer } from '../appServerClient'
import { COMMAND_EVENT, emitCommand } from '../commandEvents'
import { threadTitle, type Thread } from '../protocol'
import { threadActions } from '../session'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { AccountChip, useSignedIn } from '../account/AccountChip'
import { Icon } from '../Icon'
import { useProjects } from '../screens/Screens'
import { BrandMark } from '../BrandMark'
import type { DialogRequest } from '../dialogs/dialogTypes'
import { ThreadMenu, type MenuAnchor } from './ThreadMenu'
import { buildSidebarGroups, flattenGroups, relativeTime } from './sidebarModel'

export function useThreadList(refreshKey: number): { threads: Thread[]; error: string | null; reload(): void } {
  const [threads, setThreads] = useState<Thread[]>([])
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let active = true
    callAppServer<{ data: Thread[] }>('thread/list', { limit: 200 })
      .then((r) => { if (active) { setThreads(r.data ?? []); setError(null) } })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : String(e)) })
    return () => { active = false }
  }, [refreshKey, tick])
  // Refresh when threads change on the server.
  useEffect(() => window.codic?.appServer?.onMessage((m) => {
    if (m.kind === 'notification' && /^thread\/(started|moved|archived|unarchived|deleted|name\/updated)$|^turn\/completed$/.test(m.method)) setTick((t) => t + 1)
  }), [])
  return { threads, error, reload: () => setTick((t) => t + 1) }
}

export function Sidebar({ activeThreadId, onNavigate, drawer, onClose, onDialog }: { activeThreadId: string | null; onNavigate(hash: string): void; drawer: boolean; onClose(): void; onDialog(d: DialogRequest): void }) {
  const settings = useDesktopSettings()
  const { projects } = useProjects()
  const signedIn = useSignedIn()
  const { threads, error, reload } = useThreadList(Number(signedIn))
  const [searchOpen, setSearchOpen] = useState(false)
  const [links, setLinks] = useState(false)
  const [search, setSearch] = useState('')
  const [menuFor, setMenuFor] = useState<MenuAnchor | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const toggleCollapsed = (key: string) => setCollapsed((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const pinned = (settings['pinned-thread-ids'] as string[]) ?? []
  const unread = new Set((settings['unread-thread-ids'] as string[]) ?? [])
  const icons = settings['project-icons'] as Record<string,string>
  const iconStyle = (path:string) => icons[path] ? {color:projectIconColor(icons[path])} : undefined
  const archived = settings['archived-project-paths'] as string[]
  const groups = useMemo(() => buildSidebarGroups(threads.filter(t => !archived.includes(t.cwd)), {
    pinned, search, sections: settings['thread-sections'] as Record<string,string>,
    groupBy: settings['sidebar-group-by'] === 'recent' ? 'recent' : 'project',
    showProjectsInRecents: settings['sidebar-show-projects-in-recents'] === true,
  }), [threads, pinned, search, settings])
  const newIn = (path: string) => {
    void settingsClient.set({ 'active-project-path': path })
    onNavigate('#/new')
    if (drawer) onClose()
  }
  const add = async () => {
    try {
      const project = await window.codic.workspace.choose()
      if (project) {
        await settingsClient.set({ 'archived-project-paths': archived.filter(p => p !== project.path) })
        window.dispatchEvent(new Event('codic-projects-changed'))
        newIn(project.path)
      }
    } catch (e) { if (/sign in/i.test(String(e))) onNavigate('#/login'); else setNotice(String(e)) }
  }
  const pinnedProjects = settings['pinned-project-paths'] as string[]
  const priority = (key:string) => key === 'pinned' ? 0 : pinnedProjects.includes(key.slice(8)) ? 1 : 2
  const ordered = [...groups].sort((a,b)=>priority(a.key)-priority(b.key))
  const order = useMemo(() => flattenGroups(ordered), [ordered])

  const open = (id: string) => {
    if (unread.has(id)) void settingsClient.set({ 'unread-thread-ids': [...unread].filter((x) => x !== id) })
    onNavigate(`#/local/${encodeURIComponent(id)}`)
    if (drawer) onClose()
  }

  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id ?? ''
      const idx = activeThreadId ? order.indexOf(activeThreadId) : -1
      const num = /^thread(\d)$/.exec(id)
      if (num && settings['primary-number-shortcut-target'] === 'sidebar') { const t = order[Number(num[1]) - 1]; if (t) open(t) }
      else if (id === 'nextThread' && order.length) open(order[Math.min(order.length - 1, idx + 1)])
      else if (id === 'previousThread' && order.length) open(order[Math.max(0, idx - 1)])
      else if (id === 'toggleThreadPin' && activeThreadId) void settingsClient.set({ 'pinned-thread-ids': pinned.includes(activeThreadId) ? pinned.filter((x) => x !== activeThreadId) : [...pinned, activeThreadId] })
      else if (id === 'markThreadUnread' && activeThreadId) void settingsClient.set({ 'unread-thread-ids': [...new Set([...unread, activeThreadId])] })
      else if (id === 'clearAllUnreads') void settingsClient.set({ 'unread-thread-ids': [] })
      else if (id === 'nextThreadNeedingAttention') { const t = order.find((x) => unread.has(x) && x !== activeThreadId); if (t) open(t) }
      else if (id === 'searchChats') setSearchOpen(true)
    }
    window.addEventListener(COMMAND_EVENT, on)
    return () => window.removeEventListener(COMMAND_EVENT, on)
  })

  return (
    <nav className={`cx-sidebar${drawer ? ' drawer' : ''}`} aria-label="Chats">
      <div className="cx-sidebar-brand">
        <BrandMark size="small" decorative />
        <span className="cx-sidebar-brand-name">Codic</span>
        <button className="cx-link" type="button" title="Search chats" aria-label="Search chats" aria-expanded={searchOpen} onClick={() => { setSearch(''); setSearchOpen(!searchOpen) }}><Icon name="search" size={18}/></button>
      </div>
      <div className="cx-sidebar-top">
        <button type="button" className="cx-button primary cx-new" onClick={() => { onNavigate('#/new'); if (drawer) onClose() }}><Icon name="compose" size={16}/>New chat</button>
        {drawer && <button type="button" className="cx-link" aria-label="Close sidebar" onClick={onClose}>&times;</button>}
      </div>
      <div className="cx-shortcuts">
        <button type="button" title="Talk, plan and browse with Naarad" onClick={()=>{
          window.dispatchEvent(new CustomEvent('codic-open-url',{detail:naradUrl}))
          if(drawer)onClose()
        }}><Icon name="pet" size={17}/>Naarad</button>
        {[
          ['Space', 'folder', '#/projects'],
          ['Code Review', 'branch', '#/pull-requests'],
          ['Plugins', 'spark', '#/plugins'],
        ].map(([label,icon,hash]) => <button type="button" key={hash}
          aria-current={window.location.hash===hash?'page':undefined}
          onClick={()=>{onNavigate(hash); if(drawer)onClose()}}>
          <Icon name={icon} size={17}/>{label}
        </button>)}
        <button type="button" title="Workspace shortcuts" aria-expanded={links} onClick={()=>setLinks(!links)}>
          <Icon name="more" size={17}/>More
        </button>
      </div>
      {searchOpen && <input autoFocus onKeyDown={e => { if(e.key === 'Escape') { setSearch(''); setSearchOpen(false) } }} id="cx-sidebar-search" className="cx-input cx-sidebar-search" type="search" aria-label="Search chats" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />}
      <div className="cx-sidebar-scroll">
        {error && signedIn && <p className="cx-notice">{error}</p>}
        <div className="cx-project-label"><a href="#/projects">Projects</a><button type="button" aria-label="Add project folder" title="Add project" onClick={() => void add()}><Icon name="plus" /></button></div>
        {projects.filter(p => !archived.includes(p.path) && !groups.some(g => g.key === 'project:' + p.path) && p.name.toLowerCase().includes(search.toLowerCase())).map(p =>
          <button key={p.path} type="button" className="cx-folder-link" title={p.path} onClick={() => newIn(p.path)}><span style={iconStyle(p.path)}><Icon name="folder" /></span>{(settings['project-names'] as Record<string, string>)[p.path] || p.name}<Icon name="plus" size={14} /></button>)}
        {(!error || !signedIn) && projects.length === 0 && threads.length === 0 && <button type="button" className="cx-folder-link" onClick={() => void add()}><Icon name="folder" />Add project</button>}
        {ordered.map((g) => (
          <section key={g.key} className="cx-sidebar-group">
            <div className="cx-project-line"><button type="button" className="cx-group-toggle" aria-expanded={!collapsed.has(g.key)} onClick={() => toggleCollapsed(g.key)}>
              <span className="cx-group-caret" aria-hidden="true">{collapsed.has(g.key) ? '\u25B8' : '\u25BE'}</span>
              <span style={iconStyle(g.key.slice(8))}><Icon name={g.key === 'pinned' ? 'pin' : g.key === 'recent' ? 'history' : 'folder'} size={16} /></span>
              <span className="cx-group-title">{(settings['project-names'] as Record<string, string>)[g.key.slice(8)] || g.title}</span>
              <span className="cx-group-count">{g.threads.length}</span>
            </button>
            {g.key.startsWith('project:') && <button type="button" aria-label={'New chat in ' + g.title} onClick={() => newIn(g.key.slice(8))}><Icon name="compose" size={15} /></button>}</div>
            {!collapsed.has(g.key) && (
            <ul>
              {g.threads.map((t) => (
                <li key={`${g.key}-${t.id}`} onContextMenu={e=>{e.preventDefault(); setMenuFor({anchor:e.currentTarget,row:g.key+'-'+t.id,thread:t})}} className={`cx-thread-row${t.id === activeThreadId ? ' active' : ''}${unread.has(t.id) ? ' unread' : ''}`}>
                  {renaming?.id === g.key+'-'+t.id ? (
                    <form onSubmit={(e) => { e.preventDefault(); const n = renaming.name.trim(); setRenaming(null); if (n) void threadActions.rename(t.id, n).then(reload).catch((er) => setNotice(String(er.message))) }}>
                      <input autoFocus className="cx-input" aria-label="Chat name" value={renaming.name} onChange={(e) => setRenaming({ id: renaming.id, name: e.target.value })} onBlur={() => setRenaming(null)} />
                    </form>
                  ) : (
                    <>
                      <button type="button" className="cx-thread-link" aria-current={t.id === activeThreadId ? 'page' : undefined} onClick={() => open(t.id)}>
                        <span className="cx-thread-name">{threadTitle(t)}</span>
                        <span className="cx-muted cx-thread-time">{relativeTime(t.updatedAt)}</span>
                      </button>
                      <button type="button" className="cx-link cx-thread-more" aria-label={`More actions for ${threadTitle(t)}`} aria-haspopup="menu" aria-expanded={menuFor?.row === g.key+'-'+t.id} onClick={e => setMenuFor(menuFor?.row === g.key+'-'+t.id ? null : {anchor:e.currentTarget,row:g.key+'-'+t.id,thread:t})}>&hellip;</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
            )}
          </section>
        ))}
      </div>
      {menuFor && <ThreadMenu key={menuFor.row} target={menuFor} projects={projects} activeThreadId={activeThreadId}
        onClose={()=>setMenuFor(null)} onDialog={onDialog} notify={setNotice}
        onRename={()=>{setRenaming({id:menuFor.row,name:threadTitle(menuFor.thread)});setMenuFor(null)}} />}
      {notice && <p className="cx-notice" role="status" onClick={() => setNotice('')}>{notice}</p>}
      <AccountChip onNavigate={(h) => { if (h === '#/usage') emitCommand('openUsage'); else onNavigate(h); if (drawer) onClose() }} onDownloads={() => onDialog({ type: 'downloads' })} />
      {links && <div className="cx-sidebar-bottom">
        <button type="button" className="cx-link" onClick={() => { setLinks(false); emitCommand('commandPalette') }}>Search commands</button>
        {[['#/automations', 'Automations'], ['#/skills', 'Skills'], ['#/plugins', 'MCP & plugins'], ['#/projects', 'Projects'], ['#/archive', 'Archive'], ['#/pull-requests', 'Pull requests'], ['#/settings/general-settings', 'Settings'], ['#/classic', 'Classic workbench']].map(([h, l], index) => (
          <a key={h} href={h} className="cx-nav-item" onClick={() => { if (drawer) onClose() }}><Icon name={['calendar', 'spark', 'activity', 'folder', 'archive', 'branch', 'settings', 'window'][index]} size={15} />{l}</a>
        ))}
      </div>}
    </nav>
  )
}
