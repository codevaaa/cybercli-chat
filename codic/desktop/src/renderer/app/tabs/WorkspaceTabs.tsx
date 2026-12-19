import { Icon } from '../Icon'
import { usePopup } from '../usePopup'
import { useEffect, useState } from 'react'
import type { TabsState } from './tabsModel'
export interface TabActions { activate(id: string): void; close(id: string): void; closeOthers(id: string): void; closeRight(id: string): void; open(): void; reopen(): void; split(): void; unsplit(): void }

/** Tracks the OS window maximize state so the control toggles between Maximize and Restore. */
function useWindowMaximized(): boolean {
  const [maximized, setMaximized] = useState(false)
  useEffect(() => {
    const w = window.codic?.window
    if (!w) return
    void w.getState().then((s) => setMaximized(!!s.maximized)).catch(() => undefined)
    return w.onStateChange((s) => setMaximized(!!s.maximized))
  }, [])
  return maximized
}

export function WindowControls() {
  const maximized = useWindowMaximized()
  const win = window.codic?.window
  return (
      <div className="cx-winctl">
        <button type="button" className="cx-winctl-btn" aria-label="Minimize window" onClick={() => win?.minimize()}>&#x2212;</button>
        <button type="button" className="cx-winctl-btn" aria-label={maximized ? 'Restore window' : 'Maximize window'} aria-pressed={maximized} onClick={() => win?.toggleMaximize()}>{maximized ? '\u2750' : '\u25A1'}</button>
        <button type="button" className="cx-winctl-btn close" aria-label="Close window" onClick={() => win?.close()}>&#x2715;</button>
      </div>
  )
}

export function WorkspaceTabs({ state, actions, onBack, onForward, before, after, inset }: { before?: React.ReactNode; after?: React.ReactNode; inset?: number; state: TabsState; actions: TabActions; onBack(): void; onForward(): void }) {
  const [menu, setMenu] = useState<{ id: string; trigger: HTMLElement; x?: number; y?: number } | null>(null)
  const popup = usePopup(!!menu, () => setMenu(null), menu ?? 'below-end')
  useEffect(() => {
    if (menu && !state.tabs.some(tab => tab.id === menu.id)) setMenu(null)
  }, [menu, state.tabs])
  const inSplit = (id: string) => state.split?.includes(id) ?? false
  return (
    <div className="cx-tabbar" role="tablist" aria-label="Workspace tabs" {...popup}>
      <div className="cx-history" style={{width: inset}}>
      {before}
      <button type="button" className="cx-link" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
      <button type="button" className="cx-link" aria-label="Forward" onClick={onForward}><Icon name="forward" /></button>
      </div>
      <div className="cx-tab-strip">
        {state.tabs.map((t) => (
          <div key={t.id} role="tab" aria-selected={t.id === state.activeId} className={`cx-tab${t.id === state.activeId ? ' active' : ''}${inSplit(t.id) ? ' split' : ''}`} title={t.title}
            onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); actions.close(t.id) } }}
            onKeyDown={e => {
              if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                e.preventDefault()
                setMenu({ id: t.id, trigger: e.target as HTMLElement })
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              setMenu({ id: t.id, trigger: e.currentTarget.querySelector('.cx-tab-label')!, x: e.clientX, y: e.clientY })
            }}>
            <button type="button" className="cx-tab-label" aria-haspopup="menu" aria-expanded={menu?.id === t.id} onClick={() => actions.activate(t.id)}><Icon name={t.hash === '#/new-tab' ? 'globe' : t.hash === '#/usage' ? 'chart' : 'chat'} size={16}/><span>{t.title}</span></button>
            <button type="button" className="cx-tab-close" aria-label={`Close ${t.title}`} onClick={() => actions.close(t.id)}>&times;</button>
          </div>
        ))}
        <button type="button" className="cx-link cx-tab-new" aria-label="New tab" onClick={actions.open}>+</button>
      </div>
      {after}
      <WindowControls />
      {menu && (

        <ul className="cx-popover cx-tab-menu" role="menu" aria-label="Tab actions">
          <li role="menuitem" tabIndex={-1} onClick={() => { if (state.split) actions.unsplit(); else { actions.activate(menu.id); actions.split() } setMenu(null) }}>{state.split ? 'Unsplit' : 'Split right'}</li>
          <li role="menuitem" tabIndex={-1} onClick={() => { actions.close(menu.id); setMenu(null) }}>Close tab</li>
          <li role="menuitem" tabIndex={-1} onClick={() => { actions.closeOthers(menu.id); setMenu(null) }}>Close other tabs</li>
          <li role="menuitem" tabIndex={-1} onClick={() => { actions.closeRight(menu.id); setMenu(null) }}>Close tabs to the right</li>
          <li role="menuitem" tabIndex={-1} aria-disabled={!state.closed.length} className={state.closed.length ? '' : 'disabled'} onClick={() => { if (state.closed.length) { actions.reopen(); setMenu(null) } }}>Reopen closed</li>
        </ul>
      )}
    </div>
  )
}
