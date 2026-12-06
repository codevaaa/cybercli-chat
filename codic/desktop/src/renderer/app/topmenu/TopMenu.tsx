import { useEffect, useRef, useState } from 'react'
import type { CodicEditorInfo } from '../../../shared/contracts'
import { parseActions, type ProjectAction } from '../dialogs/dialogLogic'
import { useDesktopSettings } from '../settingsClient'
export interface TopMenuProps {
  cwd: string | null
  onNewThread(): void
  onAddAction(): void
  onEditAction(a: ProjectAction): void
  onIconDialog(): void
  onSchedule(): void
  notify(msg: string, kind?: 'info' | 'error'): void
}
export function TopMenu({ cwd, onNewThread, onAddAction, onEditAction, onIconDialog, onSchedule, notify }: TopMenuProps) {
  const settings = useDesktopSettings()
  const [open, setOpen] = useState(false)
  const [editors, setEditors] = useState<CodicEditorInfo[]>([])
  const [isRepo, setIsRepo] = useState<boolean | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const actions = cwd ? parseActions((settings['project-actions'] as Record<string, string>)?.[cwd]) : []
  useEffect(() => {
    if (!open) return
    void window.codic.project.probeEditors().then(setEditors).catch(() => setEditors([]))
    if (cwd) void window.codic.workspace.getDiff(cwd).then((d) => setIsRepo(d.isGitRepository)).catch(() => setIsRepo(null))
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc) }
  }, [open, cwd])
  const done = (p: Promise<unknown>, ok: string) => p.then(() => notify(ok)).catch((e) => notify(e instanceof Error ? e.message : String(e), 'error'))
  const close = () => setOpen(false)
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (id === 'openInEditor' && cwd) { void window.codic.project.probeEditors().then((l) => { const first = l[0]; if (first) void done(window.codic.project.openInEditor({ workspacePath: cwd, editorId: first.id }), `Opened in ${first.label}.`) }) }
      else if (id === 'initializeGit' && cwd) void done(window.codic.project.initGit(cwd), 'Git repository initialized.')
      else if (id === 'addProjectAction' && cwd) onAddAction()
    }
    window.addEventListener('codic-command', on)
    return () => window.removeEventListener('codic-command', on)
  })
  return (
    <div className="cx-topmenu" ref={ref}>
      <button type="button" className="cx-link" aria-haspopup="menu" aria-expanded={open} aria-label="Project menu" onClick={() => setOpen((o) => !o)}>&#8943;</button>
      {open && (
        <ul className="cx-popover cx-topmenu-list" role="menu" aria-label="Project menu">
          <li role="menuitem" onClick={() => { close(); onNewThread() }}>New thread</li>
          <li className="cx-menu-label" role="presentation">Environment</li>
          <li role="menuitemradio" aria-checked="true">This machine</li>
          <li className="cx-menu-label" role="presentation">Open in editor</li>
          {!cwd && <li className="cx-muted" role="presentation">Open a project first</li>}
          {cwd && editors.map((ed) => <li key={ed.id} role="menuitem" onClick={() => { close(); void done(window.codic.project.openInEditor({ workspacePath: cwd, editorId: ed.id }), `Opened in ${ed.label}.`) }}>{ed.label}</li>)}
          {cwd && <li className="cx-menu-label" role="presentation">Actions</li>}
          {actions.map((a) => (
            <li key={a.id} role="menuitem" onClick={() => { close(); void window.codic.terminal.run(cwd as string, a.command).then((r) => notify(r.timedOut ? `${a.name} timed out.` : `${a.name} finished with exit code ${r.exitCode}.`, r.exitCode === 0 ? 'info' : 'error')).catch((e) => notify(String(e.message), 'error')) }}>
              Run {a.name} <button type="button" className="cx-link" aria-label={`Edit ${a.name}`} onClick={(e) => { e.stopPropagation(); close(); onEditAction(a) }}>Edit</button>
            </li>
          ))}
          {cwd && <li role="menuitem" onClick={() => { close(); onAddAction() }}>Add action...</li>}
          {cwd && <li role="menuitem" onClick={() => { close(); onSchedule() }}>Schedule a task...</li>}
          {cwd && <li role="menuitem" onClick={() => { close(); onIconDialog() }}>Project icon...</li>}
          {cwd && isRepo === false && <li role="menuitem" onClick={() => { close(); void done(window.codic.project.initGit(cwd), 'Git repository initialized.') }}>Initialize Git</li>}
        </ul>
      )}
    </div>
  )
}
