import { useMemo, useState } from 'react'
import { acceleratorFromEvent, COMMANDS, effectiveKeys, findConflicts, formatAccelerator, normalizeAccelerator, sanitizeOverrides, type CommandDef } from '../../../shared/commands'
import { settingsClient, useDesktopSettings } from '../settingsClient'

export function KeyboardShortcutsPage() {
  const values = useDesktopSettings()
  const overrides = useMemo(() => sanitizeOverrides(values.keybindingOverrides), [values.keybindingOverrides])
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<string | null>(null)
  const [notice, setNotice] = useState<string>('')

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return COMMANDS.filter((c) => {
      if (!q) return true
      return c.title.toLowerCase().includes(q) || c.id.toLowerCase().includes(q) || effectiveKeys(c, overrides).some((k) => formatAccelerator(k, platform).toLowerCase().includes(q))
    })
  }, [query, overrides, platform])

  const grouped = useMemo(() => {
    const map = new Map<string, CommandDef[]>()
    for (const c of rows) map.set(c.group, [...(map.get(c.group) ?? []), c])
    return [...map]
  }, [rows])

  const save = (next: Record<string, string[]>) => void settingsClient.set({ keybindingOverrides: next })

  const bind = (cmd: CommandDef, accelerator: string) => {
    const conflicts = findConflicts(cmd.id, accelerator, overrides)
    if (conflicts.length) {
      setNotice(`${formatAccelerator(accelerator, platform)} is already used by ${conflicts.map((id) => COMMANDS.find((c) => c.id === id)?.title ?? id).join(', ')}.`)
      return
    }
    setNotice('')
    save({ ...overrides, [cmd.id]: [accelerator] })
  }

  return (
    <div className="cx-shortcuts">
      <div className="cx-toolbar">
        <input className="cx-input" type="search" aria-label="Search shortcuts" placeholder="Search by command or keystroke" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="cx-button" disabled={!Object.keys(overrides).length} onClick={() => { setNotice(''); save({}) }}>Reset all</button>
      </div>
      {notice && <p role="alert" className="cx-notice">{notice}</p>}
      {grouped.map(([group, cmds]) => (
        <section key={group} className="cx-section">
          <h3 className="cx-section-title">{group}</h3>
          <div className="cx-card">
            {cmds.map((cmd) => {
              const keys = effectiveKeys(cmd, overrides)
              const changed = cmd.id in overrides
              const isRecording = recording === cmd.id
              return (
                <div key={cmd.id} className="cx-row" data-command={cmd.id}>
                  <div className="cx-row-text"><span className="cx-row-label">{cmd.title}</span></div>
                  <div className="cx-row-control cx-keys">
                    {isRecording ? (
                      <input autoFocus readOnly className="cx-input cx-recorder" aria-label={`Press new shortcut for ${cmd.title}`} value="Press keys... (Esc cancels, Backspace clears)"
                        onBlur={() => setRecording(null)}
                        onKeyDown={(e) => {
                          e.preventDefault(); e.stopPropagation()
                          if (e.key === 'Escape') { setRecording(null); return }
                          if (e.key === 'Backspace' || e.key === 'Delete') { setNotice(''); save({ ...overrides, [cmd.id]: [] }); setRecording(null); return }
                          const accel = acceleratorFromEvent(e.nativeEvent, platform)
                          if (!accel) return
                          bind(cmd, normalizeAccelerator(accel, platform))
                          setRecording(null)
                        }} />
                    ) : (
                      <>
                        {keys.length ? keys.map((k) => <kbd key={k} className="cx-kbd">{formatAccelerator(k, platform)}</kbd>) : <span className="cx-muted">Unassigned</span>}
                        <button type="button" className="cx-link" onClick={() => setRecording(cmd.id)}>Change</button>
                        {changed && <button type="button" className="cx-link" onClick={() => { const { [cmd.id]: _drop, ...rest } = overrides; save(rest) }}>Reset</button>}
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ))}
      {!grouped.length && <p className="cx-muted">No shortcuts match your search.</p>}
    </div>
  )
}
