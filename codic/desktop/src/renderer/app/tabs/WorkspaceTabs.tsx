import { useEffect, useState } from 'react'
import type { TabsState } from './tabsModel'
export interface TabActions { activate(id: string): void; close(id: string): void; closeOthers(id: string): void; closeRight(id: string): void; open(): void; reopen(): void; split(): void; unsplit(): void }
export function WorkspaceTabs({ state, actions, onBack, onForward }: { state: TabsState; actions: TabActions; onBack(): void; onForward(): void }) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  useEffect(() => {
    if (!menu) return
    const off = () => setMenu(null)
    window.addEventListener('mousedown', off); window.addEventListener('blur', off)
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('blur', off) }
  }, [menu])
  const inSplit = (id: string) => state.split?.includes(id) ?? false
  return (
    <div className="cx-tabbar" role="tablist" aria-label="Workspace tabs">
      <button type="button" className="cx-link" aria-label="Back" onClick={onBack}>&larr;</button>
      <button type="button" className="cx-link" aria-label="Forward" onClick={onForward}>&rarr;</button>
      {state.tabs.map((t, i) => (
        <div key={t.id} role="tab" aria-selected={t.id === state.activeId} className={`cx-tab${t.id === state.activeId ? ' active' : ''}${inSplit(t.id) ? ' split' : ''}`} title={t.title}
          onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); actions.close(t.id) } }}
          onContextMenu={(e) => { e.preventDefault(); setMenu({ id: t.id, x: e.clientX, y: e.clientY }) }}>
          <button type="button" className="cx-tab-label" onClick={() => actions.activate(t.id)}>{i < 9 && <span className="cx-tab-num">{i + 1}</span>}{t.title}</button>
          <button type="button" className="cx-tab-close" aria-label={`Close ${t.title}`} onClick={() => actions.close(t.id)}>&times;</button>
        </div>
      ))}
      <button type="button" className="cx-link" aria-label="New tab" onClick={actions.open}>+</button>
      <span className="cx-shell-spacer" />
      {state.split ? <button type="button" className="cx-link" onClick={actions.unsplit}>Unsplit</button> : <button type="button" className="cx-link" disabled={!state.activeId} onClick={actions.split}>Split</button>}
      <button type="button" className="cx-link" disabled={!state.closed.length} onClick={actions.reopen}>Reopen closed</button>
      {menu && (
        <ul className="cx-popover cx-tab-menu" role="menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
          <li role="menuitem" onClick={() => { actions.close(menu.id); setMenu(null) }}>Close tab</li>
          <li role="menuitem" onClick={() => { actions.closeOthers(menu.id); setMenu(null) }}>Close other tabs</li>
          <li role="menuitem" onClick={() => { actions.closeRight(menu.id); setMenu(null) }}>Close tabs to the right</li>
          <li role="menuitem" onClick={() => { actions.activate(menu.id); actions.split(); setMenu(null) }}>Split right</li>
        </ul>
      )}
    </div>
  )
}
