import { useEffect, useMemo, useRef, useState } from 'react'
import type { CodicSearchHit } from '../../../shared/contracts'
import { Dialog } from './Dialog'
import { rankFiles } from './dialogLogic'
export function FilePicker({ cwd, onPick, onClose }: { cwd: string | null; onPick(file: string): void; onClose(): void }) {
  const [files, setFiles] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!cwd) return
    window.codic.project.listFiles(cwd).then(setFiles).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [cwd])
  const shown = useMemo(() => rankFiles(files, query), [files, query])
  return (
    <Dialog title="Go to file" onClose={onClose}>
      {!cwd ? <p className="cx-empty">Open a project first.</p> : (
        <>
          <input className="cx-input" data-autofocus aria-label="File name" placeholder="Type a file name" value={query}
            onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(shown.length - 1, i + 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
              else if (e.key === 'Enter' && shown[index]) { e.preventDefault(); onPick(shown[index]) }
            }} />
          <ul className="cx-result-list" role="listbox" aria-label="Files">
            {shown.map((f, i) => <li key={f} role="option" aria-selected={i === index} className={i === index ? 'active' : ''} onMouseEnter={() => setIndex(i)} onClick={() => onPick(f)}>{f}</li>)}
            {!shown.length && <li className="cx-empty">{files.length ? 'No files match.' : 'No files found.'}</li>}
          </ul>
        </>
      )}
      {error && <p className="cx-error" role="alert">{error}</p>}
    </Dialog>
  )
}
export function ProjectSearchDialog({ cwd, onPick, onClose }: { cwd: string | null; onPick(file: string): void; onClose(): void }) {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<CodicSearchHit[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState('')
  const seq = useRef(0)
  useEffect(() => {
    if (!cwd || !query.trim()) { setHits([]); setState('idle'); return }
    const mine = ++seq.current
    setState('busy')
    const t = window.setTimeout(() => {
      window.codic.project.search(cwd, query).then((r) => { if (mine === seq.current) { setHits(r); setState('done'); setError('') } })
        .catch((e) => { if (mine === seq.current) { setError(e instanceof Error ? e.message : String(e)); setState('done') } })
    }, 200)
    return () => window.clearTimeout(t)
  }, [cwd, query])
  return (
    <Dialog title="Search in project" onClose={onClose} wide>
      {!cwd ? <p className="cx-empty">Open a project first.</p> : (
        <>
          <input className="cx-input" data-autofocus type="search" aria-label="Search text" placeholder="Search file contents" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className="cx-result-list" aria-label="Results">
            {hits.map((h) => <li key={`${h.file}:${h.line}`} onClick={() => onPick(h.file)}><span className="cx-result-file">{h.file}:{h.line}</span><span className="cx-muted cx-result-text">{h.text}</span></li>)}
            {state === 'done' && !hits.length && !error && <li className="cx-empty">No matches.</li>}
          </ul>
          {state === 'busy' && <p className="cx-muted" role="status">Searching...</p>}
        </>
      )}
      {error && <p className="cx-error" role="alert">{error}</p>}
    </Dialog>
  )
}
