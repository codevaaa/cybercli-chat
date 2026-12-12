import { useEffect, useRef, useState } from 'react'
import type { BrowserState } from '../../../shared/contracts'
import type { TabsState } from './tabsModel'
import { emitCommand } from '../commandEvents'

export function useBrowserTabs(tabs: TabsState, close: (id:string)=>void) {
  const onClose = useRef(close)
  onClose.current = close
  const [pages, setPages] = useState<Record<string, BrowserState>>({})
  const ids = useRef<string[]>([])
  useEffect(() => {
    const api = window.codic?.window
    const off = api?.onBrowserState?.(page => {
      if (ids.current.includes(page.id)) setPages(prev => ({ ...prev, [page.id]: page }))
    })
    const keys = api?.onBrowserKey?.((id, key) => {
      if (key === 'l') document.querySelector<HTMLInputElement>('[data-browser="' + id + '"] input')?.select()
      else if (key === 'r') void api.browserTab(id, { type: 'reload' }).catch(() => {})
      else if (key === 'w') onClose.current(id)
      else emitCommand('newTab')
    })
    return () => {
      off?.(); keys?.()
      for (const id of ids.current) void api?.browserTab?.(id, { type: 'close' }).catch(() => {})
    }
  }, [])
  useEffect(() => {
    const next = tabs.tabs.filter(t => t.hash === '#/new-tab').map(t => t.id)
    const removed = ids.current.filter(id => !next.includes(id))
    ids.current = next
    if (!removed.length) return
    for (const id of removed) void window.codic?.window.browserTab?.(id, { type: 'close' }).catch(() => {})
    setPages(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => next.includes(id))))
  }, [tabs.tabs])
  return { pages, clear: (id: string) => setPages(prev => {
    const next = {...prev}; delete next[id]; return next
  }) }
}
