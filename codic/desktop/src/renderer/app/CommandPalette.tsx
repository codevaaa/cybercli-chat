import { useEffect, useMemo, useRef, useState } from 'react'
import { COMMANDS, effectiveKeys, formatAccelerator, type KeybindingOverrides } from '../../shared/commands'
import { SETTINGS_PAGES } from './settings/pages'

export interface PaletteEntry { id: string; label: string; hint: string; run: { type: 'command'; id: string } | { type: 'settings'; slug: string } | { type: 'route'; hash: string } }

const ROUTES: Array<[string, string]> = [
  ['#/new', 'Go to: New chat (agent service)'], ['#/projects', 'Go to: Projects'], ['#/archive', 'Go to: Archive'],
  ['#/automations', 'Go to: Automations'], ['#/pull-requests', 'Go to: Pull requests'], ['#/skills', 'Go to: Skills'], ['#/plugins', 'Go to: MCP and plugins'],
  ['#/first-run', 'Go to: Setup'], ['#/', 'Go to: Classic workbench'],
]

export function buildPaletteEntries(overrides: KeybindingOverrides, platform: string): PaletteEntry[] {
  const commands = COMMANDS.filter((c) => c.id !== 'commandPalette' && !/^(thread|recentThread|environmentAction)\d$/.test(c.id)).map<PaletteEntry>((c) => ({
    id: `cmd:${c.id}`, label: c.title, hint: effectiveKeys(c, overrides).slice(0, 1).map((k) => formatAccelerator(k, platform)).join(''), run: { type: 'command', id: c.id },
  }))
  const pages = SETTINGS_PAGES.map<PaletteEntry>((p) => ({ id: `settings:${p.slug}`, label: `Settings: ${p.label}`, hint: '', run: { type: 'settings', slug: p.slug } }))
  const routes = ROUTES.map<PaletteEntry>(([hash, label]) => ({ id: `route:${hash}`, label, hint: '', run: { type: 'route', hash } }))
  return [...commands, ...routes, ...pages]
}

/** Subsequence-style score: lower is better, -1 means no match. */
export function scoreEntry(label: string, query: string): number {
  const l = label.toLowerCase(); const q = query.toLowerCase().trim()
  if (!q) return 0
  const idx = l.indexOf(q)
  if (idx >= 0) return idx
  let pos = 0
  for (const ch of q) { pos = l.indexOf(ch, pos); if (pos < 0) return -1; pos += 1 }
  return 100 + pos
}

export function CommandPalette({ overrides, onRun, onClose }: { overrides: KeybindingOverrides; onRun(entry: PaletteEntry): void; onClose(): void }) {
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const all = useMemo(() => buildPaletteEntries(overrides, platform), [overrides, platform])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const results = useMemo(() => all.map((e) => ({ e, s: scoreEntry(e.label, query) })).filter((r) => r.s >= 0).sort((a, b) => a.s - b.s).slice(0, 40).map((r) => r.e), [all, query])
  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setActive(0), [query])
  return (
    <div className="cx-palette-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="cx-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input ref={inputRef} className="cx-input cx-palette-input" placeholder="Type a command or setting" aria-label="Command" role="combobox" aria-expanded="true" aria-controls="cx-palette-list" aria-activedescendant={results[active] ? `cx-pal-${results[active].id}` : undefined}
          value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); onClose() }
            else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(results.length - 1, a + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
            else if (e.key === 'Enter' && results[active]) { e.preventDefault(); onRun(results[active]) }
          }} />
        <ul id="cx-palette-list" className="cx-palette-list" role="listbox">
          {results.map((r, i) => (
            <li key={r.id} id={`cx-pal-${r.id}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''} onMouseMove={() => setActive(i)} onClick={() => onRun(r)}>
              <span>{r.label}</span><span className="cx-muted">{r.hint}</span>
            </li>
          ))}
          {results.length === 0 && <li className="cx-muted cx-empty" role="presentation">No matches.</li>}
        </ul>
      </div>
    </div>
  )
}
