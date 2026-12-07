import { useEffect, useState } from 'react'
import type { GitChangeInfo } from '../../../shared/contracts'
import { Dialog } from './Dialog'
import { allSelected, canCommit, defaultSelection, statusLabel, toggleAll, toggleStage } from './commitLogic'

/**
 * Reviews the working-tree change list and stages the ticked files before committing, so a commit
 * never runs a blind `git add -A` (gitOps.gitCommit stages exactly this list). A file already staged
 * outside this dialog stays in the index and is committed too, which the note below states in the UI.
 */
export function CommitDialog({ cwd, onClose, notify }: { cwd: string; onClose(): void; notify(msg: string, kind?: 'info' | 'error'): void }) {
  const [changes, setChanges] = useState<GitChangeInfo[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    window.codic.git.changes(cwd)
      .then((list) => { if (active) { setChanges(list); setSelected(defaultSelection(list)) } })
      .catch((e) => { if (active) { setChanges([]); setError(e instanceof Error ? e.message : String(e)) } })
    return () => { active = false }
  }, [cwd])

  const alreadyStaged = (changes ?? []).some((c) => c.staged)
  const commit = async () => {
    setBusy(true); setError('')
    try {
      const r = await window.codic.git.commit({ workspacePath: cwd, message, paths: selected })
      if (r.committed) { notify('Changes committed.'); onClose() }
      else { setError(r.output) }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  return (
    <Dialog title="Commit changes" onClose={onClose} wide>
      {changes === null ? (
        <p className="cx-muted">Loading changes…</p>
      ) : changes.length === 0 ? (
        <p className="cx-empty">No changes to commit.</p>
      ) : (
        <>
          <div className="cx-row">
            <label className="cx-check"><input type="checkbox" checked={allSelected(selected, changes)} onChange={() => setSelected(toggleAll(selected, changes))} /> Stage all ({selected.length}/{changes.length})</label>
          </div>
          <ul className="cx-stage-list" aria-label="Changed files">
            {changes.map((c) => (
              <li key={c.path}>
                <label className="cx-check">
                  <input type="checkbox" checked={selected.includes(c.path)} onChange={() => setSelected(toggleStage(selected, c.path))} />
                  <span className="cx-badge">{statusLabel(c.status)}</span>
                  <span className="cx-stage-path">{c.path}</span>
                </label>
              </li>
            ))}
          </ul>
          {alreadyStaged && <p className="cx-muted">Files already staged outside Codic are included in this commit even when unchecked here.</p>}
        </>
      )}
      <label className="cx-form">Commit message
        <textarea className="cx-input cx-textarea" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Describe the change" />
      </label>
      {error && <p className="cx-error" role="alert">{error}</p>}
      <div className="cx-actions cx-modal-actions">
        <button type="button" className="cx-button" onClick={onClose}>Cancel</button>
        <button type="button" className="cx-button primary" disabled={busy || !canCommit(message, selected.length, alreadyStaged)} onClick={() => void commit()}>Commit</button>
      </div>
    </Dialog>
  )
}

/** Create a new branch or switch to an existing one, wired to window.codic.git. */
export function BranchDialog({ cwd, onClose, notify }: { cwd: string; onClose(): void; notify(msg: string, kind?: 'info' | 'error'): void }) {
  const [branches, setBranches] = useState<string[]>([])
  const [current, setCurrent] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    window.codic.git.branches(cwd).then((b) => { if (active) setBranches(b) }).catch(() => undefined)
    window.codic.git.status(cwd).then((s) => { if (active) setCurrent(s.branch) }).catch(() => undefined)
    return () => { active = false }
  }, [cwd])

  const run = async (action: () => Promise<void>, ok: string) => {
    setBusy(true); setError('')
    try { await action(); notify(ok); onClose() }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }

  return (
    <Dialog title="Branches" onClose={onClose}>
      <form className="cx-form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void run(() => window.codic.git.createBranch({ workspacePath: cwd, name: name.trim() }), `Created branch ${name.trim()}.`) }}>
        <label>New branch
          <input className="cx-input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="feature/name" />
        </label>
        <p className="cx-muted">Branches off the current branch{current ? ` (${current})` : ''}.</p>
        <div className="cx-actions"><button type="submit" className="cx-button primary" disabled={busy || !name.trim()}>Create and switch</button></div>
      </form>
      {branches.length > 0 && (
        <div className="cx-card">
          {branches.map((b) => (
            <div key={b} className="cx-row">
              <div className="cx-row-text"><span className="cx-row-label">{b}{b === current ? ' ' : ''}{b === current && <span className="cx-badge">current</span>}</span></div>
              <div className="cx-row-control"><button type="button" className="cx-link" disabled={busy || b === current} onClick={() => void run(() => window.codic.git.checkout({ workspacePath: cwd, name: b }), `Switched to ${b}.`)}>Switch</button></div>
            </div>
          ))}
        </div>
      )}
      {error && <p className="cx-error" role="alert">{error}</p>}
      <div className="cx-actions cx-modal-actions"><button type="button" className="cx-button" onClick={onClose}>Close</button></div>
    </Dialog>
  )
}
