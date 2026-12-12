import { Icon } from '../Icon'
import { useEffect, useRef, useState } from 'react'
import type { CodicProfile, CodicUpdateCheck, CodicWebsitePage } from '../../../shared/contracts'
import { ProfileEditor, initialsFor } from './ProfileEditor'
import { effectiveKeys, formatAccelerator, getCommand } from '../../../shared/commands'
import { accountChip, accountMenuEntries, HELP_ENTRIES, updateAffordance, type UpdateAffordance } from './accountModel'
import { useAccount } from './useAccount'
import { emitCommand } from '../commandEvents'
import { BrandMark } from '../BrandMark'
import { usePetState, shortcutLabel } from '../settings/PetsPage'
export function useSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    const auth = window.codic?.auth
    if (!auth) return
    let pending = true
    void auth.isSignedIn().then((value) => { if (pending) setSignedIn(value) }).catch(() => { if (pending) setSignedIn(false) })
    const ready = () => { pending = false; setSignedIn(true) }
    const off = auth.onSignedOut(() => { pending = false; setSignedIn(false) })
    window.addEventListener('codic-session-ready', ready)
    return () => { pending = false; off(); window.removeEventListener('codic-session-ready', ready) }
  }, [])
  return signedIn
}
/** App self-update state, mirrored from the main process so the account menu can offer a one-click update. */
export function useUpdateState(): CodicUpdateCheck | null {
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
  const [profile, setProfile] = useState<CodicProfile | null>(null)
  const [editing, setEditing] = useState(false)
  useEffect(()=>{
    if (!signedIn) { setProfile(null); setEditing(false); return }
    if (editing || !window.codic?.account?.profile) return
    let active = true
    void window.codic.account.profile().then(value=>{if (active) setProfile(value)}).catch(()=>{})
    return ()=>{active=false}
  },[signedIn, editing, summary?.user.id])
  const [open, setOpen] = useState(false)
  const [help, setHelp] = useState(false)
  const pet = usePetState()
  const ref = useRef<HTMLDivElement>(null)
  const chip = accountChip(summary, signedIn)
  const name = signedIn && profile?.name || chip.name
  const avatar = signedIn && profile?.avatar ? <img alt="" src={profile.avatar}/> : initialsFor(name)
  const editProfile = () => { setOpen(false); setHelp(false); setEditing(true) }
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
    if (id === 'usage') onNavigate('#/usage')
    else if (id === 'buyCredits') void window.codic.app.openWebsite('/pricing')
    else if (id === 'pullRequests') onNavigate('#/pull-requests')
    else if (id === 'downloads') onDownloads()
    else if (id === 'joinCommunity') void window.codic.app.openWebsite('/community')
    else if (id === 'settings') onNavigate('#/settings/general-settings')
    else if (id === 'signIn') onNavigate('#/login')
    else if (id === 'logOut') emitCommand('logOut')
  }
  const runUpdate = (a: UpdateAffordance) => {
    if (a.action === 'busy') return
    setOpen(false); setHelp(false)
    const app = window.codic.app
    const action = a.action === 'install' ? app.installUpdate() : a.action === 'manual' ? app.openWebsite('/downloads/codic') : app.downloadUpdate()
    void action.catch(() => onNavigate('#/settings/about'))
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
            <span className="cx-avatar">{avatar}</span>
            <div><strong>{name}</strong>
            {chip.plan && <span className="cx-muted">{chip.plan}</span>}</div>
            {chip.signedIn && <button type="button" title={error || 'Refresh credits'} className="cx-link" aria-label="Refresh credits" onClick={refresh}><Icon name="refresh" size={14}/></button>}
          </li>
          {affordance && (affordance.action === 'busy'
            ? <li className="cx-account-update cx-muted" role="presentation">{affordance.label}</li>
            : <li role="menuitem" tabIndex={0} className="cx-account-update" onClick={() => runUpdate(affordance)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); runUpdate(affordance) } }}>{affordance.label}</li>)}
          {signedIn && <li role="menuitem" tabIndex={0} onClick={editProfile}
            onKeyDown={e=>{if (e.key==='Enter' || e.key===' ') {e.preventDefault(); editProfile()}}}>
            <Icon name="user"/><span>Edit profile</span>
          </li>}
          {window.codic?.companion && <li role="menuitem" tabIndex={0} onClick={()=>{setOpen(false);void pet.toggle()}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.currentTarget.click()}}}>
            <Icon name="pet"/><span>{pet.state.enabled?'Hide pet':'Show pet'}</span><small className="cx-account-hint cx-muted">{shortcutLabel(pet.state.shortcut)}</small>
          </li>}
          {accountMenuEntries(signedIn).map((e) => (
            <li key={e.id} role="menuitem" tabIndex={0} className={e.danger ? 'danger' : ''} aria-haspopup={e.id === 'help' ? 'menu' : undefined} aria-expanded={e.id === 'help' ? help : undefined}
              onClick={() => act(e.id)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(e.id) } }}>
              <Icon name={({ usage:'chart', buyCredits:'plus', pullRequests:'branch', downloads:'download', joinCommunity:'chat', settings:'settings', help:'help', logOut:'logout', signIn:'user' } as Record<string,string>)[e.id]}/><span>{e.label}</span>
              {e.id === 'usage' && <small className="cx-muted cx-account-hint">{error ? 'Unavailable' : chip.credits}</small>}
              {e.id === 'settings' && settingsHint && <span className="cx-muted cx-account-hint">{settingsHint}</span>}
              {e.id === 'help' && <span className="cx-muted cx-account-chevron" aria-hidden="true">{'\u203a'}</span>}
            </li>
          ))}
          {help && HELP_ENTRIES.map((h) => <li key={h.id} role="menuitem" tabIndex={0} className="cx-sub" onClick={() => helpAct(h.id, h.page)} onKeyDown={(ev) => { if (ev.key === 'Enter') helpAct(h.id, h.page) }}>{h.label}</li>)}
        </ul>
      )}
      <button type="button" className="cx-account-chip" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className={`cx-avatar${chip.signedIn ? '' : ' brand'}`} aria-hidden="true">{chip.signedIn ? avatar : <BrandMark size="small" decorative />}</span>
        <span className="cx-account-text"><span className="cx-account-name">{name}</span>{chip.plan && <span className="cx-muted">{chip.plan}</span>}<span className="cx-muted">{chip.signedIn ? chip.credits : 'Sign in'}</span></span><Icon name="chevron" />
      </button>
      {editing && signedIn && <ProfileEditor fallback={summary?.user.email?.split('@')[0] ?? ''} onClose={()=>setEditing(false)} onSaved={value=>{setProfile(value);setEditing(false)}}/>}
    </div>
  )
}
