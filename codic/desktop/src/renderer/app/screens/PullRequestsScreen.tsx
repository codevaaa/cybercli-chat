import { useCallback, useEffect, useState } from 'react'
import type { GithubPullDetail, GithubPullSummary, WorkspaceInfo } from '../../../shared/contracts'
import { useDesktopSettings } from '../settingsClient'
import { parsePullRequestUrl } from '../dialogs/dialogLogic'
import { threadTitle, type Thread } from '../protocol'
import { useAppServerQuery } from '../appServerClient'
import { GithubConnectCard, useGithubConnection } from './GithubConnect'

type StateFilter = 'open' | 'closed' | 'all'

export const prStateLabel = (pull: Pick<GithubPullSummary, 'state' | 'draft'>): string => (pull.state === 'open' && pull.draft ? 'Draft' : pull.state === 'merged' ? 'Merged' : pull.state === 'closed' ? 'Closed' : 'Open')

function PullDetailView({ workspacePath, number, onBack }: { workspacePath: string; number: number; onBack(): void }) {
  const [detail, setDetail] = useState<GithubPullDetail | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setDetail(null); setError('')
    window.codic.github.getPull({ workspacePath, number }).then((d) => { if (active) setDetail(d) }).catch((e) => { if (active) setError(e instanceof Error ? e.message : 'Could not load the pull request.') })
    return () => { active = false }
  }, [workspacePath, number])
  return (
    <div className="cx-card">
      <div className="cx-actions"><button type="button" className="cx-link" onClick={onBack}>Back to list</button></div>
      {error && <p role="alert" className="cx-error">{error}</p>}
      {!detail && !error && <p className="cx-muted">Loading pull request...</p>}
      {detail && (
        <>
          <h2 className="cx-section-title">{detail.title} <span className="cx-muted">#{detail.number}</span></h2>
          <p className="cx-muted">{prStateLabel(detail)} &middot; {detail.author} &middot; {detail.headRef} into {detail.baseRef} &middot; +{detail.additions} -{detail.deletions} in {detail.changedFiles} file{detail.changedFiles === 1 ? '' : 's'}{detail.mergeable === false ? ' \u00b7 has conflicts' : ''}</p>
          {detail.body && <pre className="cx-output">{detail.body}</pre>}
          <div className="cx-actions"><button type="button" className="cx-button" onClick={() => void window.codic.history.copyText(detail.url)}>Copy link</button></div>
          {detail.files.map((f) => (
            <details key={f.filename} className="cx-row stacked">
              <summary className="cx-row-label">{f.filename} <span className="cx-muted">{f.status} &middot; +{f.additions} -{f.deletions}</span></summary>
              {f.patch ? <pre className="cx-output">{f.patch}</pre> : <p className="cx-muted">No text diff for this file.</p>}
            </details>
          ))}
          {detail.files.length < detail.changedFiles && <p className="cx-muted">Showing the first {detail.files.length} files. Open the pull request on GitHub to see the rest.</p>}
        </>
      )}
    </div>
  )
}

/** GitHub pull requests for the selected project, plus pull requests linked to chats. */
export function PullRequestsScreen() {
  const settings = useDesktopSettings()
  const github = useGithubConnection()
  const [projects, setProjects] = useState<WorkspaceInfo[]>([])
  const [project, setProject] = useState('')
  const [filter, setFilter] = useState<StateFilter>('open')
  const [pulls, setPulls] = useState<GithubPullSummary[] | null>(null)
  const [repoLabel, setRepoLabel] = useState('')
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const links = (settings['thread-linked-pull-requests'] as Record<string, string>) ?? {}
  const q = useAppServerQuery<{ data: Thread[] }>('thread/list', { limit: 200 })
  const titles = new Map((q.data?.data ?? []).map((t) => [t.id, threadTitle(t)]))
  const rows = Object.entries(links).map(([threadId, url]) => ({ threadId, url, link: parsePullRequestUrl(url) })).filter((r) => r.link)

  useEffect(() => {
    window.codic.workspace.listProjects().then((list) => { setProjects(list); setProject((cur) => cur || list[0]?.path || '') }).catch(() => setProjects([]))
  }, [])

  const load = useCallback(() => {
    if (!project || !github.info?.connected) { setPulls(null); return }
    setError(''); setPulls(null)
    window.codic.github.listPulls({ workspacePath: project, state: filter })
      .then((r) => { setPulls(r.pulls); setRepoLabel(r.repo ? `${r.repo.owner}/${r.repo.repo}` : '') })
      .catch((e) => { setPulls([]); setError(e instanceof Error ? e.message : 'Could not load pull requests.') })
  }, [project, filter, github.info?.connected])
  useEffect(load, [load])

  const interval = Number(settings['git-pr-poll-interval-seconds']) || 15
  useEffect(() => {
    if (!github.info?.connected || !project || selected !== null) return
    const timer = setInterval(load, Math.max(15, interval) * 1000)
    return () => clearInterval(timer)
  }, [github.info?.connected, project, selected, load, interval])

  return (
    <div className="cx-screen">
      <header className="cx-screen-head"><h1 className="cx-page-title">Pull requests</h1></header>
      <div className="cx-screen-body">
        <div className="cx-card">
          {github.loading ? <p className="cx-muted">Checking GitHub connection...</p> : <GithubConnectCard info={github.info} onChange={github.refresh} />}
        </div>
        {github.info?.connected && (
          selected !== null && project ? <PullDetailView workspacePath={project} number={selected} onBack={() => setSelected(null)} /> : (
            <div className="cx-card">
              <div className="cx-row">
                <div className="cx-row-text"><span className="cx-row-label">Project</span>{repoLabel && <span className="cx-row-desc">{repoLabel}</span>}</div>
                <div className="cx-row-control">
                  <select className="cx-select" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
                    {projects.length === 0 && <option value="">No projects yet</option>}
                    {projects.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
                  </select>
                  <select className="cx-select" aria-label="State" value={filter} onChange={(e) => setFilter(e.target.value as StateFilter)}>
                    <option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option>
                  </select>
                  <button type="button" className="cx-button" onClick={load}>Refresh</button>
                </div>
              </div>
              {error && <p role="alert" className="cx-error">{error}</p>}
              {pulls === null && !error && <p className="cx-muted">Loading pull requests...</p>}
              {pulls && !error && pulls.length === 0 && <p className="cx-empty">{repoLabel ? 'No pull requests match.' : 'This project has no GitHub remote.'}</p>}
              {pulls?.map((p) => (
                <div key={p.number} className="cx-row">
                  <div className="cx-row-text"><span className="cx-row-label">{p.title} <span className="cx-muted">#{p.number}</span></span><span className="cx-row-desc">{prStateLabel(p)} &middot; {p.author} &middot; {p.headRef} into {p.baseRef}</span></div>
                  <div className="cx-row-control"><button type="button" className="cx-link" onClick={() => setSelected(p.number)}>View</button></div>
                </div>
              ))}
            </div>
          )
        )}
        <div className="cx-card">
          <h2 className="cx-section-title">Linked to chats</h2>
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
      </div>
    </div>
  )
}
