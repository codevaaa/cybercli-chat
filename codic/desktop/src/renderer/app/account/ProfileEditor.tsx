import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import type { CodicProfile } from '../../../shared/contracts'
import { Dialog } from '../dialogs/Dialog'
import { Icon } from '../Icon'
import './profile.css'

export function initialsFor(name: string) {
  const parts = name.trim().split(/\s+/)
  const letters = parts.length < 2 ? [...parts[0]].slice(0,2) : [[...parts[0]][0], [...parts[parts.length-1]][0]]
  return letters.join('').toUpperCase() || '?'
}

export async function profilePhoto(file: File): Promise<string> {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || !file.size || file.size>5*1024*1024) {
    throw new Error('Choose a PNG, JPEG or WebP photo up to 5 MB.')
  }
  const bitmap = await createImageBitmap(file).catch(()=>{ throw new Error('This photo could not be opened.') })
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const ctx = canvas.getContext('2d')
    if (!ctx || !side) throw new Error('Unable to resize this photo.')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, (bitmap.width-side)/2, (bitmap.height-side)/2, side, side, 0, 0, 96, 96)
    return canvas.toDataURL('image/png')
  } finally { bitmap.close() }
}

const message = (e: unknown) => e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Profile service unavailable.'
export function ProfileEditor({ fallback, onSaved, onClose }: {
  fallback: string
  onSaved(profile: CodicProfile): void
  onClose(): void
}) {
  const [draft, setDraft] = useState<CodicProfile | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(()=>{
    let active = true
    void window.codic.account.profile().then(p=>{
      if (active) setDraft({...p, name:p.name || fallback.slice(0,64)})
    }).catch(e=>{if (active) setError(message(e))})
    return ()=>{active=false}
  },[retry])
  const photo = async (file:File) => {
    setError('')
    setBusy(true)
    try {
      const avatar = await profilePhoto(file)
      setDraft(previous=>previous && {...previous,avatar})
    } catch(e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  const save = async (event:FormEvent) => {
    event.preventDefault()
    if (!draft || busy) return
    const name = draft.name.trim()
    const username = draft.username.trim().toLowerCase()
    if (!name) { setError('Enter your name.'); return }
    if (!/^[a-z0-9_]{3,30}$/.test(username)) { setError('Use 3–30 letters, numbers or underscores for your username.'); return }
    setBusy(true)
    setError('')
    try {
      onSaved(await window.codic.account.profile({...draft,name,username}))
    } catch(e) { setError(message(e)) }
    finally { setBusy(false) }
  }
  return createPortal(<Dialog title={draft?.revision ? 'Edit your profile' : 'Set up your profile'} onClose={()=>{if (!busy) onClose()}}>
    <form className="cx-profile-editor" onSubmit={save}>
      <button className="cx-profile-close" aria-label="Close profile" type="button" onClick={onClose} disabled={busy}><Icon name="close"/></button>
      {draft ? <>
        <input hidden ref={fileInput} type="file" aria-label="Profile photo" accept="image/png,image/jpeg,image/webp"
          onChange={e=>{const file=e.target.files?.[0];e.target.value='';if (file) void photo(file)}}/>
        <button type="button" className="cx-profile-photo" aria-label="Choose profile photo" title="Choose a PNG, JPEG or WebP photo up to 5 MB" disabled={busy} onClick={()=>fileInput.current?.click()}>
          {draft.avatar ? <img alt="" src={draft.avatar}/> : initialsFor(draft.name)}
          <span><Icon name="compose"/></span>
        </button>
        <p>Choose how you appear in Codic.</p>
        {draft.avatar && <button type="button" className="cx-link" disabled={busy} onClick={()=>setDraft({...draft,avatar:''})}>Remove photo</button>}
        <label>Name<input aria-label="Name" autoComplete="name" maxLength={64} disabled={busy} value={draft.name}
          onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label>Username<span className="cx-profile-handle">@<input aria-label="Username" autoComplete="username" maxLength={30} spellCheck={false} disabled={busy}
          value={draft.username} placeholder="username" onChange={e=>setDraft({...draft,username:e.target.value.replace(/^@/,'').toLowerCase()})}/></span></label>
        <label className="cx-profile-public">Make profile public
          <button type="button" role="switch" aria-label="Make profile public" aria-checked={draft.isPublic} disabled={busy}
            className={'cx-switch'+(draft.isPublic?' on':'')} onClick={()=>setDraft({...draft,isPublic:!draft.isPublic})}><span className="cx-switch-thumb"/></button>
        </label>
        <p aria-live="polite">{draft.isPublic ? 'Anyone can see your name, username and photo.' : 'Only you can see your profile.'}</p>
      </> : !error && <p role="status">Loading profile…</p>}
      {error && <p role="alert" className="cx-error">{error}</p>}
      {draft ? <button className="cx-profile-finish" type="submit" disabled={busy}>{busy?'Please wait…':draft.revision?'Save changes':'Finish'}</button>
        : error && <button className="cx-profile-finish" type="button" onClick={()=>{setError('');setRetry(n=>n+1)}}>Try again</button>}
    </form>
  </Dialog>,document.body)
}
