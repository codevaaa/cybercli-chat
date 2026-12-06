import { useEffect, useRef, useState } from 'react'
import type { CodicWebsitePage } from '../../../shared/contracts'
import { accountChip, accountMenuEntries, HELP_ENTRIES } from './accountModel'
import { useAccount } from './useAccount'
import { emitCommand } from '../commandEvents'
import { BrandMark } from '../BrandMark'
export function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    const auth = window.codic?.auth
    if (!auth) return
    void auth.getItem('codic-auth').then((v) => setSignedIn(!!v)).catch(() => setSignedIn(false))
    return auth.onSignedOut(() => setSignedIn(false))
  }, [])
  return signedIn
}
/** Account chip at the bottom of the sidebar. The menu opens upward. */
export function AccountChip({ onNavigate, onDownloads }: { onNavigate(hash: string): void; onDownloads(): void }) {
  const signedIn = useSignedIn()
  const { summary, error, refresh } = useAccount(signedIn)
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const chip = accountChip(summary, signedIn)
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setHelp(false) } }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); setHelp(false) } }
    window.addEventListener('mousedown', off); window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('mousedown', off); window.removeEventListener('keydown', esc) }
  }, [open])
  const act = (id: string) => {
    if (id === 'help') { setHelp((h) => !h); return }
    setOpen(false); setHelp(false)
    if (id === 'usage') onNavigate('#/settings/usage')
    else if (id === 'buyCredits') void window.codic.app.openWebsite('/pricing')
    else if (id === 'pullRequests') onNavigate('#/pull-requests')
    else if (id === 'downloads') onDownloads()
    else if (id === 'settings') onNavigate('#/settings/general-settings')
    else if (id === 'signIn') void window.codic.auth.beginCodevaSignIn().catch(() => undefined)
    else if (id === 'logOut') emitCommand('logOut')
  }
  const helpAct = (id: string, page?: CodicWebsitePage) => {
    setOpen(false); setHelp(false)
    if (id === 'shortcuts') onNavigate('#/settings/keyboard-shortcuts')
    else if (page) void window.codic.app.openWebsite(page)
  }
  return (
    <div className="cx-account" ref={ref}>
      {open && (
        <ul className="cx-popover cx-account-menu" role="menu" aria-label="Account">
          <li className="cx-account-head" role="presentation">
            <strong>{chip.name}</strong>
            {chip.plan && <span className="cx-muted">{chip.plan}</span>}
            {chip.signedIn && <span className="cx-muted" title={error || undefined}>{error ? 'Credits unavailable' : chip.credits}{' '}<button type="button" className="cx-link" aria-label="Refresh credits" onClick={refresh}>Refresh</button></span>}
          </li>
          {accountMenuEntries(signedIn).map((e) => (
            <li key={e.id} role="menuitem" tabIndex={0} className={e.danger ? 'danger' : ''} aria-haspopup={e.id === 'help' ? 'menu' : undefined} aria-expanded={e.id === 'help' ? help : undefined}
              onClick={() => act(e.id)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(e.id) } }}>{e.label}{e.id === 'help' ? ' \u203a' : ''}</li>
          ))}
          {help && HELP_ENTRIES.map((h) => <li key={h.id} role="menuitem" tabIndex={0} className="cx-sub" onClick={() => helpAct(h.id, h.page)} onKeyDown={(ev) => { if (ev.key === 'Enter') helpAct(h.id, h.page) }}>{h.label}</li>)}
        </ul>
      )}
      <button type="button" className="cx-account-chip" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`cx-avatar${chip.signedIn ? '' : ' brand'}`} aria-hidden="true">{chip.signedIn ? chip.initials : <BrandMark size="small" decorative />}</span>
        <span className="cx-account-text"><span className="cx-account-name">{chip.name}</span><span className="cx-muted">{chip.signedIn ? chip.credits : 'Sign in'}</span></span>
      </button>
    </div>
  )
}
