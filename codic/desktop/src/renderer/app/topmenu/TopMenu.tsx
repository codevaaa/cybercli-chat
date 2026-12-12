import { useEffect, useRef, useState } from 'react'
import type { CodicEditorInfo, GitStatusInfo } from '../../../shared/contracts'
import { parseActions, type ProjectAction } from '../dialogs/dialogLogic'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { buildTopMenu, preferredEditor } from './topMenuModel'
export interface TopMenuProps {
  cwd: string | null
  onNewThread(): void
  onAddAction(): void
  onEditAction(a: ProjectAction): void
  onIconDialog(): void
  onSchedule(): void
  onCommit(): void
  onBranch(): void
  notify(msg: string, kind?: 'info' | 'error'): void
}
export function TopMenu({ cwd, onNewThread, onAddAction, onEditAction, onIconDialog, onSchedule, onCommit, onBranch, notify }: TopMenuProps) {
  const settings = useDesktopSettings()
  const [open, setOpen] = useState(false)
  const [editors, setEditors] = useState<CodicEditorInfo[]>([])
  const [git, setGit] = useState<GitStatusInfo | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const scripts = cwd ? parseActions((settings['project-actions'] as Record<string, string>)?.[cwd]) : []
  useEffect(() => {
    if (!open) return
    void window.codic.project.probeEditors().then(setEditors).catch(() => setEditors([]))
    if (cwd) void window.codic.git.status(cwd).then(setGit).catch(() => setGit(null))
    else setGit(null)
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc) }
  }, [open, cwd])
  const done = (p: Promise<unknown>, ok: string) => p.then(() => notify(ok)).catch((e) => notify(e instanceof Error ? e.message : String(e), 'error'))
  const close = () => setOpen(false)
  const runScript = (s: ProjectAction) => {
    close()
    void window.codic.terminal.run(cwd as string, s.command)
      .then((r) => notify(r.timedOut ? `${s.name} timed out.` : `${s.name} finished with exit code ${r.exitCode}.`, r.exitCode === 0 ? 'info' : 'error'))
      .catch((e) => notify(String(e.message), 'error'))
  }
  const openEditor = (editorId: string, label: string) => {
    close()
    if (cwd) void done(window.codic.project.openInEditor({ workspacePath: cwd, editorId })
      .then(()=>settingsClient.set({'preferred-editor':editorId})), `Opened in ${label}.`)
  }
  const command = (id: string) => {
    close()
    if (id === 'newThread') onNewThread()
    else if (id === 'addScript') onAddAction()
    else if (id === 'schedule') onSchedule()
    else if (id === 'icon') onIconDialog()
    else if (id === 'commit') onCommit()
    else if (id === 'branch') onBranch()
    else if (id === 'initGit' && cwd) void done(window.codic.project.initGit(cwd), 'Git repository initialized.')
    else if (id === 'push' && cwd) void done(window.codic.git.push({ workspacePath: cwd }), 'Pushed to the upstream branch.')
    else if (id === 'publish' && cwd) void done(window.codic.git.push({ workspacePath: cwd }), 'Repository published.')
  }
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (id === 'openInEditor' && cwd) {
        void window.codic.project.probeEditors().then((list)=>{
          const editor = preferredEditor(list,settings['preferred-editor'])
          if(editor) openEditor(editor.id,editor.label)
        }).catch(e=>notify(String(e.message),'error'))
      }
      else if (id === 'initializeGit' && cwd) void done(window.codic.project.initGit(cwd), 'Git repository initialized.')
      else if (id === 'addProjectAction' && cwd) onAddAction()
    }
    window.addEventListener('codic-command', on)
    return () => window.removeEventListener('codic-command', on)
  })
  const entries = buildTopMenu({ cwd, editors, scripts, git })
  return (
    <div className="cx-topmenu" ref={ref}>
      <button type="button" className="cx-link" aria-haspopup="menu" aria-expanded={open} aria-label="Project menu" onClick={() => setOpen((o) => !o)}>&#8943;</button>
      {open && (
        <ul className="cx-popover cx-topmenu-list" role="menu" aria-label="Project menu">
          {entries.map((e) => {
            if (e.kind === 'label') return <li key={e.id} className="cx-menu-label" role="presentation">{e.label}</li>
            if (e.kind === 'note') return <li key={e.id} className="cx-muted" role="presentation">{e.label}</li>
            if (e.kind === 'radio') return <li key={e.id} role="menuitemradio" aria-checked={e.checked}>{e.label}</li>
            if (e.kind === 'editor') return <li key={e.id} role="menuitem" onClick={() => openEditor(e.editorId, e.label)}>{e.label}</li>
            if (e.kind === 'script') return (
              <li key={e.id} role="menuitem" onClick={() => runScript({ id: e.scriptId, name: e.name, command: e.command })}>
                {e.label} <button type="button" className="cx-link" aria-label={`Edit ${e.name}`} onClick={(ev) => { ev.stopPropagation(); close(); onEditAction({ id: e.scriptId, name: e.name, command: e.command }) }}>Edit</button>
              </li>
            )
            return <li key={e.id} role="menuitem" className={e.danger ? 'danger' : ''} onClick={() => command(e.id)}>{e.label}</li>
          })}
        </ul>
      )}
    </div>
  )
}
