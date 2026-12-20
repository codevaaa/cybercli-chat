import { useEffect, useMemo, useRef, useState } from 'react'
import type { CodicSearchHit, ProjectRelation } from '../../../shared/contracts'
import { Dialog } from './Dialog'
import { rankFiles } from './dialogLogic'
import { isAllowedTextPath, MAX_CONTEXT_FILES } from '../../../shared/attachmentPolicy'

function FolderSelection({cwd, files, attached, onAttach}: {cwd:string; files:string[]; attached:string[]; onAttach(files:string[]):void}) {
  const [folder, setFolder] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [related, setRelated] = useState<ProjectRelation[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')
  async function findRelated() {
    setScanning(true)
    setError('')
    try {
      const matches = await window.codic.project.relatedFiles(cwd, selected)
      setRelated(matches.filter(match => !attached.includes(match.file)))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not index this project.')
    } finally { setScanning(false) }
  }
  const available = useMemo(() => files.filter(f => !attached.includes(f)), [files, attached])
  const folders = useMemo(() => {
    const names = new Set<string>()
    for (const file of available) {
      for (let i=file.indexOf('/'); i>=0; i=file.indexOf('/', i+1)) names.add(file.slice(0,i+1))
    }
    return [...names].sort()
  }, [available])
  const candidates = available.filter(f => f.startsWith(folder))
  const remaining = MAX_CONTEXT_FILES - attached.length
  return <>
    <select className="cx-select" aria-label="Project folder" disabled={scanning} value={folder} onChange={e => { setFolder(e.target.value); setSelected([]); setRelated(null); setError('') }}>
      <option value="">Project root</option>
      {folders.map(name => <option key={name} value={name}>{name}</option>)}
    </select>
    <div className="cx-actions">
      <button type="button" className="cx-link" disabled={scanning || !candidates.length || candidates.length > remaining} onClick={()=>{ setSelected(candidates); setRelated(null) }}>Select folder</button>
      <button type="button" className="cx-link" disabled={scanning} onClick={()=>{setSelected([]); setRelated(null); setError('')}}>Clear</button>
      <button type="button" className="cx-link" disabled={scanning || !selected.length || selected.length >= remaining} onClick={findRelated}>{scanning ? 'Indexing…' : 'Find related files'}</button>
      <small>{selected.length} of {remaining} available slots · 64 KB per file · 140 KB total</small>
    </div>
    <small>Find relative imports in up to 256 JavaScript and TypeScript files locally. Only checked files are attached.</small>
    {error && <p role="alert" className="cx-error">{error}</p>}
    <div className="cx-folder-files" aria-busy={scanning}>
      {related && <p role="status">{related.length ? 'Related files' : 'No additional imports found in this scan.'}</p>}
      {related?.map(({file, source, direction}) => <label key={file}>
        <input type="checkbox" checked={selected.includes(file)} disabled={scanning || (!selected.includes(file) && selected.length>=remaining)}
          onChange={e=>setSelected(e.target.checked ? [...selected,file] : selected.filter(f=>f!==file))}/>
        <span>{file}<br/><small>{source} {direction} {file}</small></span>
      </label>)}
      {related && <p>Project files</p>}
      {[...new Set([...selected.filter(f=>!f.startsWith(folder)), ...candidates])].filter(file=>!related?.some(r=>r.file===file)).map(file => <label key={file}><input type="checkbox" checked={selected.includes(file)}
        disabled={scanning || (!selected.includes(file) && selected.length>=remaining)}
        onChange={e=>{setRelated(null); setSelected(e.target.checked ? [...selected,file] : selected.filter(f=>f!==file))}}/>{file}</label>)}
      {!candidates.length && <p className="cx-empty">No more supported text files in this folder.</p>}
    </div>
    <button type="button" className="cx-button primary" disabled={!selected.length || selected.length>remaining} onClick={()=>onAttach(selected)}>Attach selected files ({selected.length})</button>
  </>
}

export function FilePicker({ cwd, onPick, onClose, imagesOnly, selection }: { imagesOnly?: boolean; cwd: string | null; onPick(file: string): void; onClose(): void; selection?:{attached:string[]; onAttach(files:string[]):void} }) {
  const [folders, setFolders] = useState(false)
  const [files, setFiles] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    setFiles([])
    setIndex(0)
    setError('')
    if (!cwd) return
    let current = true
    window.codic.project.listFiles(cwd).then(list => {
      if (current) setFiles(selection ? list.filter(isAllowedTextPath) : list)
    }).catch((e) => { if (current) setError(e instanceof Error ? e.message : String(e)) })
    return () => { current = false; void window.codic.project.cancelScan().catch(() => {}) }
  }, [cwd, !!selection])
  const shown = useMemo(() => rankFiles(imagesOnly ? files.filter(f => /\.(png|jpe?g|webp)$/i.test(f)) : files, query), [files, query, imagesOnly])
  return (
    <Dialog title={imagesOnly ? 'Attach project image (up to 2 MB)' : selection ? 'Files and folders' : 'Go to file'} onClose={onClose}>
      {selection && <div className="cx-actions">
        <button type="button" className="cx-button" aria-pressed={!folders} onClick={()=>setFolders(false)}>Files</button>
        <button type="button" className="cx-button" aria-pressed={folders} onClick={()=>setFolders(true)}>Folders</button>
      </div>}
      {!cwd ? <p className="cx-empty">Open a project first.</p> : selection && folders ? <FolderSelection key={cwd} cwd={cwd} files={files} {...selection}/> : (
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
    const mine = ++seq.current
    setHits([])
    setError('')
    if (!cwd || !query.trim()) { setState('idle'); return }
    let started = false
    setState('busy')
    const t = window.setTimeout(() => {
      started = true
      window.codic.project.search(cwd, query).then((r) => { if (mine === seq.current) { setHits(r); setState('done'); setError('') } })
        .catch((e) => { if (mine === seq.current) { setError(e instanceof Error ? e.message : String(e)); setState('done') } })
    }, 200)
    return () => {
      ++seq.current
      window.clearTimeout(t)
      if (started) void window.codic.project.cancelScan().catch(() => {})
    }
  }, [cwd, query])
  return (
    <Dialog title="Search in project" onClose={onClose} wide>
      {!cwd ? <p className="cx-empty">Open a project first.</p> : (
        <>
          <input className="cx-input" data-autofocus type="search" maxLength={200} aria-label="Search text" placeholder="Search file contents" value={query} onChange={(e) => setQuery(e.target.value)} />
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
