import { useDesktopSettings } from '../settingsClient'
import { parsePullRequestUrl } from '../dialogs/dialogLogic'
import { threadTitle, type Thread } from '../protocol'
import { useAppServerQuery } from '../appServerClient'
/** Pull requests linked to chats. Browsing remote pull requests needs a Git host connection, which is not part of this version. */
export function PullRequestsScreen() {
  const settings = useDesktopSettings()
  const links = (settings['thread-linked-pull-requests'] as Record<string, string>) ?? {}
  const q = useAppServerQuery<{ data: Thread[] }>('thread/list', { limit: 200 })
  const titles = new Map((q.data?.data ?? []).map((t) => [t.id, threadTitle(t)]))
  const rows = Object.entries(links).map(([threadId, url]) => ({ threadId, url, link: parsePullRequestUrl(url) })).filter((r) => r.link)
  return (
    <div className="cx-screen">
      <header className="cx-screen-head"><h1 className="cx-page-title">Pull requests</h1></header>
      <div className="cx-screen-body">
        <div className="cx-card">
          {!rows.length && <p className="cx-empty">No pull requests linked yet. Open a chat and choose Link pull request from its menu.</p>}
          {rows.map((r) => (
            <div key={r.threadId} className="cx-row">
              <div className="cx-row-text"><span className="cx-row-label">{r.link?.label}</span><span className="cx-row-desc">{r.link?.host} &middot; {titles.get(r.threadId) ?? 'Chat'}</span></div>
              <div className="cx-row-control">
                <button type="button" className="cx-link" onClick={() => { window.location.hash = `#/local/${encodeURIComponent(r.threadId)}` }}>Open chat</button>
                <button type="button" className="cx-link" onClick={() => void window.codic.history.copyText(r.url)}>Copy link</button>
              </div>
            </div>
          ))}
        </div>
        <p className="cx-muted">Connecting a Git host to list, review and merge pull requests is planned for a later version.</p>
      </div>
    </div>
  )
}
