import { useEffect, useMemo, useState } from 'react'
import { callAppServer } from '../appServerClient'
import { COMMAND_EVENT } from '../commandEvents'
import { threadTitle, type Thread } from '../protocol'
import { threadActions } from '../session'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { AccountChip } from '../account/AccountChip'
import { BrandMark } from '../BrandMark'
import type { DialogRequest } from '../dialogs/dialogTypes'
import { threadStore } from '../threadStore'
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
    if (m.kind === 'notification' && /^thread\/(started|archived|unarchived|deleted|name\/updated)$|^turn\/completed$/.test(m.method)) setTick((t) => t + 1)
  }), [])
  return { threads, error, reload: () => setTick((t) => t + 1) }
}

function ThreadMenu({ thread, pinned, unread, onDone, onRename, onDialog }: { thread: Thread; pinned: boolean; unread: boolean; onDone(msg?: string): void; onRename(): void; onDialog(d: DialogRequest): void }) {
  const settings = useDesktopSettings()
  const list = (k: string) => ((settings[k] as string[]) ?? [])
  const toggleIn = (k: string, on: boolean) => void settingsClient.set({ [k]: on ? [...new Set([...list(k), thread.id])] : list(k).filter((x) => x !== thread.id) })
  const run = (p: Promise<unknown>) => p.then(() => onDone()).catch((e) => onDone(e instanceof Error ? e.message : String(e)))
  return (
    <ul className="cx-popover cx-thread-menu" role="menu">
      <li role="menuitem" onClick={() => { if (pinned) { onDialog({ type: 'unpinThread', threadId: thread.id }); onDone(); return } toggleIn('pinned-thread-ids', true); onDone() }}>{pinned ? 'Unpin' : 'Pin'}</li>
      <li role="menuitem" onClick={onRename}>Rename</li>
      <li role="menuitem" onClick={() => { toggleIn('unread-thread-ids', !unread); onDone() }}>{unread ? 'Mark as read' : 'Mark as unread'}</li>
      <li role="menuitem" onClick={() => run(threadActions.fork(thread.id).then((t) => { window.location.hash = `#/local/${encodeURIComponent(t.id)}` }))}>Fork</li>
      <li role="menuitem" onClick={() => { void window.codic.history.copyText(thread.cwd); onDone('Working directory copied.') }}>Copy working directory</li>
      <li role="menuitem" onClick={() => { if (threadStore.get().activeTurn[thread.id]) { onDialog({ type: 'stopAndArchive', threadId: thread.id }); onDone(); return } run(threadActions.archive(thread.id)) }}>Archive</li>
      <li role="menuitem" onClick={() => { onDialog({ type: 'summarize', threadId: thread.id }); onDone() }}>Summarize into a new chat</li>
      <li role="menuitem" onClick={() => { onDialog({ type: 'linkPr', threadId: thread.id }); onDone() }}>Link pull request</li>
      <li role="menuitem" className="danger" onClick={() => { onDialog({ type: 'deleteThread', threadId: thread.id }); onDone() }}>Delete</li>
    </ul>
  )
}

export function Sidebar({ activeThreadId, onNavigate, drawer, onClose, onDialog }: { activeThreadId: string | null; onNavigate(hash: string): void; drawer: boolean; onClose(): void; onDialog(d: DialogRequest): void }) {
  const settings = useDesktopSettings()
  const { threads, error, reload } = useThreadList(0)
  const [search, setSearch] = useState('')
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const toggleCollapsed = (key: string) => setCollapsed((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  const pinned = (settings['pinned-thread-ids'] as string[]) ?? []
  const unread = new Set((settings['unread-thread-ids'] as string[]) ?? [])
  const groups = useMemo(() => buildSidebarGroups(threads, {
    pinned, search,
    groupBy: settings['sidebar-group-by'] === 'recent' ? 'recent' : 'project',
    showProjectsInRecents: settings['sidebar-show-projects-in-recents'] === true,
  }), [threads, pinned, search, settings])
  const order = useMemo(() => flattenGroups(groups), [groups])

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
      else if (id === 'searchChats') document.getElementById('cx-sidebar-search')?.focus()
    }
    window.addEventListener(COMMAND_EVENT, on)
    return () => window.removeEventListener(COMMAND_EVENT, on)
  })

  return (
    <nav className={`cx-sidebar${drawer ? ' drawer' : ''}`} aria-label="Chats">
      <div className="cx-sidebar-brand">
        <BrandMark size="small" decorative />
        <span className="cx-sidebar-brand-name">Codic</span>
      </div>
      <div className="cx-sidebar-top">
        <button type="button" className="cx-button primary cx-new" onClick={() => { onNavigate('#/new'); if (drawer) onClose() }}>New chat</button>
        <button type="button" className="cx-icon-button" aria-label="Open command palette" title="Search commands and settings" onClick={() => void window.codic?.commands?.run('commandPalette')}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M7 1a6 6 0 1 0 3.76 10.69l3.27 3.28a.75.75 0 1 0 1.06-1.06l-3.28-3.27A6 6 0 0 0 7 1Zm0 1.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Z" fill="currentColor" /></svg>
        </button>
        {drawer && <button type="button" className="cx-link" aria-label="Close sidebar" onClick={onClose}>&times;</button>}
      </div>
      <input id="cx-sidebar-search" className="cx-input cx-sidebar-search" type="search" aria-label="Search chats" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="cx-sidebar-scroll">
        {error && <p className="cx-notice">{error}</p>}
        {!error && threads.length === 0 && <p className="cx-empty">No chats yet.</p>}
        {groups.map((g) => (
          <section key={g.key} className="cx-sidebar-group">
            <button type="button" className="cx-group-toggle" aria-expanded={!collapsed.has(g.key)} onClick={() => toggleCollapsed(g.key)}>
              <span className="cx-group-caret" aria-hidden="true">{collapsed.has(g.key) ? '\u25B8' : '\u25BE'}</span>
              <span className="cx-group-title">{g.title}</span>
              <span className="cx-group-count">{g.threads.length}</span>
            </button>
            {!collapsed.has(g.key) && (
            <ul>
              {g.threads.map((t) => (
                <li key={`${g.key}-${t.id}`} className={`cx-thread-row${t.id === activeThreadId ? ' active' : ''}${unread.has(t.id) ? ' unread' : ''}`}>
                  {renaming?.id === t.id ? (
                    <form onSubmit={(e) => { e.preventDefault(); const n = renaming.name.trim(); setRenaming(null); if (n) void threadActions.rename(t.id, n).then(reload).catch((er) => setNotice(String(er.message))) }}>
                      <input autoFocus className="cx-input" aria-label="Chat name" value={renaming.name} onChange={(e) => setRenaming({ id: t.id, name: e.target.value })} onBlur={() => setRenaming(null)} />
                    </form>
                  ) : (
                    <>
                      <button type="button" className="cx-thread-link" aria-current={t.id === activeThreadId ? 'page' : undefined} onClick={() => open(t.id)}>
                        <span className="cx-thread-name">{threadTitle(t)}</span>
                        <span className="cx-muted cx-thread-time">{relativeTime(t.updatedAt)}</span>
                      </button>
                      <button type="button" className="cx-link cx-thread-more" aria-label={`More actions for ${threadTitle(t)}`} aria-haspopup="menu" aria-expanded={menuFor === t.id} onClick={() => setMenuFor(menuFor === t.id ? null : t.id)}>&hellip;</button>
                      {menuFor === t.id && <ThreadMenu thread={t} pinned={pinned.includes(t.id)} unread={unread.has(t.id)}
                        onRename={() => { setMenuFor(null); setRenaming({ id: t.id, name: threadTitle(t) }) }}
                        onDialog={onDialog} onDone={(msg) => { setMenuFor(null); if (msg) setNotice(msg); reload() }} />}
                    </>
                  )}
                </li>
              ))}
            </ul>
            )}
          </section>
        ))}
      </div>
      {notice && <p className="cx-notice" role="status" onClick={() => setNotice('')}>{notice}</p>}
      <AccountChip onNavigate={(h) => { onNavigate(h); if (drawer) onClose() }} onDownloads={() => onDialog({ type: 'downloads' })} />
      <div className="cx-sidebar-bottom">
        {[['#/automations', 'Automations'], ['#/skills', 'Skills'], ['#/plugins', 'MCP & plugins'], ['#/projects', 'Projects'], ['#/archive', 'Archive'], ['#/pull-requests', 'Pull requests'], ['#/settings/general-settings', 'Settings'], ['#/', 'Classic workbench']].map(([h, l]) => (
          <a key={h} href={h} className="cx-nav-item" onClick={() => { if (drawer) onClose() }}>{l}</a>
        ))}
      </div>
    </nav>
  )
}
