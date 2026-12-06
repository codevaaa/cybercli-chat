import { useEffect, useRef, useState } from 'react'
import type { CodicUpdateCheck, CodicWebsitePage } from '../../../shared/contracts'
import { effectiveKeys, formatAccelerator, getCommand } from '../../../shared/commands'
import { accountChip, accountMenuEntries, HELP_ENTRIES, updateAffordance, type UpdateAffordance } from './accountModel'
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
/** App self-update state, mirrored from the main process so the account menu can offer a one-click update. */
function useUpdateState(): CodicUpdateCheck | null {
  const [state, setState] = useState<CodicUpdateCheck | null>(null)
  useEffect(() => {
    const app = window.codic?.app
    if (!app) return
    void app.getUpdateState().then(setState).catch(() => undefined)
    return app.onUpdateState(setState)
  }, [])
  return state
}
/** Account chip at the bottom of the sidebar. The menu opens upward. */
export function AccountChip({ onNavigate, onDownloads }: { onNavigate(hash: string): void; onDownloads(): void }) {
  const signedIn = useSignedIn()
  const { summary, error, refresh } = useAccount(signedIn)
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const chip = accountChip(summary, signedIn)
  const affordance = updateAffordance(useUpdateState())
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const settingsCmd = getCommand('settings')
  const settingsHint = settingsCmd ? formatAccelerator(effectiveKeys(settingsCmd, {})[0] ?? '', platform) : ''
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
    else if (id === 'joinCommunity') void window.codic.app.openWebsite('/community')
    else if (id === 'settings') onNavigate('#/settings/general-settings')
    else if (id === 'signIn') void window.codic.auth.beginCodevaSignIn().catch(() => undefined)
    else if (id === 'logOut') emitCommand('logOut')
  }
  const runUpdate = (a: UpdateAffordance) => {
    if (a.action === 'busy') return
    setOpen(false); setHelp(false)
    if (a.action === 'install') void window.codic.app.installUpdate().catch(() => undefined)
    else void window.codic.app.downloadUpdate().catch(() => undefined)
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
          {affordance && (affordance.action === 'busy'
            ? <li className="cx-account-update cx-muted" role="presentation">{affordance.label}</li>
            : <li role="menuitem" tabIndex={0} className="cx-account-update" onClick={() => runUpdate(affordance)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); runUpdate(affordance) } }}>{affordance.label}</li>)}
          {accountMenuEntries(signedIn).map((e) => (
            <li key={e.id} role="menuitem" tabIndex={0} className={e.danger ? 'danger' : ''} aria-haspopup={e.id === 'help' ? 'menu' : undefined} aria-expanded={e.id === 'help' ? help : undefined}
              onClick={() => act(e.id)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(e.id) } }}>
              <span>{e.label}</span>
              {e.id === 'settings' && settingsHint && <span className="cx-muted cx-account-hint">{settingsHint}</span>}
              {e.id === 'help' && <span className="cx-muted cx-account-chevron" aria-hidden="true">{'\u203a'}</span>}
            </li>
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
