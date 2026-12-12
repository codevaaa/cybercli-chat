import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, Camera, LockKeyhole, Pencil, X } from 'lucide-react'
import { accountKey, avatarPreview, codicRequest, useCodicData } from '@lib/codicAccount'
import './codicAccount.css'

function Avatar({ profile }) {
  const words = profile.name.trim().split(/\s+/)
  const initials = [words[0][0], words.length > 1 ? words.at(-1)[0] : words[0][1]].join('').toUpperCase()
  return <span className="cd-avatar" aria-hidden="true">
    {profile.avatar ? <img alt="" src={profile.avatar} /> : initials || 'C'}
  </span>
}

function ProfileEditor({ session, initial, close }) {
  const dialog = useRef(null)
  const photo = useRef(null)
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const client = useQueryClient()
  useEffect(() => {
    const current = dialog.current
    current.showModal()
    return () => current.close()
  }, [])
  const changePhoto = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError('')
    setBusy(true)
    try {
      const avatar = await avatarPreview(file)
      setDraft(previous => ({ ...previous, avatar }))
    } catch (reason) {
      setError(reason.message)
    } finally { setBusy(false) }
  }
  const save = async event => {
    event.preventDefault()
    if (busy) return
    if (!draft.name.trim()) return setError('Enter your name.')
    setBusy(true)
    setError('')
    const key = accountKey(session, '/coder/profile')
    try {
      const saved = await codicRequest('/coder/profile', {
        session, body: { ...draft, name: draft.name.trim(), username: draft.username.toLowerCase() },
      })
      if (!saved.profile) throw new Error()
      await client.cancelQueries({ queryKey: key })
      if (dialog.current?.open) {
        client.setQueryData(key, saved)
        close()
      }
    } catch (reason) {
      if (reason.status === 409) void client.invalidateQueries({ queryKey: key })
      setError([400, 409].includes(reason.status) ? reason.message :
        reason.status === 401 ? 'Your session expired. Sign in again.' : 'Could not save your profile. Try again.')
    } finally { setBusy(false) }
  }
  return <dialog className="cd-account-editor" aria-labelledby="cd-edit-title" ref={dialog}
    onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={save}>
      <fieldset disabled={busy}>
        <button className="cd-close" type="button" aria-label="Close editor" onClick={close}><X size={18} /></button>
        <input type="file" aria-label="Photo" ref={photo} hidden accept="image/png,image/jpeg,image/webp" onChange={changePhoto} />
        <button className="cd-photo" type="button" onClick={() => photo.current.click()} aria-label="Choose photo">
          <Avatar profile={draft} /><span><Camera size={16} /></span>
        </button>
        {draft.avatar && <button type="button" className="cd-link" onClick={() => setDraft({ ...draft, avatar: '' })}>Remove photo</button>}
        <h2 id="cd-edit-title">{draft.revision ? 'Edit your profile' : 'Set up your profile'}</h2>
        <p>Use the same profile on the web and in Codic.</p>
        <label>Name<input aria-label="Name" required maxLength={64} autoComplete="name" value={draft.name}
          onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
        <label>Username<input aria-label="Username" required maxLength={30} pattern="[a-zA-Z0-9_]{3,30}"
          title="3–30 letters, numbers or underscores" autoComplete="username" spellCheck={false}
          value={draft.username} placeholder="username" onChange={e => setDraft({ ...draft, username: e.target.value.replace(/^@/, '').toLowerCase() })} /></label>
        <label>Make profile public<input type="checkbox" role="switch" checked={draft.isPublic}
          onChange={e => setDraft({ ...draft, isPublic: e.target.checked })} /></label>
        <p aria-live="polite">{draft.isPublic ? 'Anyone can see your name, username and photo.' : 'Only you can see your profile.'}</p>
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="cd-submit">{busy ? 'Please wait…' : draft.revision ? 'Save changes' : 'Finish'}</button>
      </fieldset>
    </form>
  </dialog>
}

export function ProfileSummary({ session }) {
  const { data, isPending, isError, refetch } = useCodicData(session, '/coder/profile')
  const [editing, setEditing] = useState(false)
  const profile = data?.profile
  if (isPending) return <p role="status">Loading profile…</p>
  if (!profile || (isError && !editing)) return <p role="alert">Could not load profile. <button className="cd-link" onClick={() => refetch()}>Retry</button></p>
  const accountName = session.user.user_metadata?.name
  const view = { ...profile, name: profile.name || (typeof accountName === 'string' ? accountName.slice(0, 64) : '') }
  return <>
    <div className="cd-profile">
      <Avatar profile={view} />
      <div>
        <h2>{view.name || 'Your Codic profile'}</h2>
        {view.isPublic ? <Link className="cd-link" to={'/codic/u/' + view.username}>@{view.username}<ArrowUpRight size={14}/></Link>
          : <span><LockKeyhole size={12} />{view.username ? '@' + view.username + ' · Private' : 'Private'}</span>}
      </div>
      <button className="cd-button" type="button" onClick={() => setEditing(true)}><Pencil size={14} /> Edit profile</button>
    </div>
    {editing && <ProfileEditor session={session} initial={view} close={() => setEditing(false)} />}
  </>
}

export function CodicPublicProfile() {
  const { username } = useParams()
  const handle = /^[a-zA-Z0-9_]{3,30}$/.test(username) ? username.toLowerCase() : '-'
  const { data, error, isPending, refetch } = useCodicData(null, '/coder/profiles/' + handle, { refresh: true })
  const profile = data?.profile
  return <div className="cd-account cd-share">
    <article>
      <div className="cd-public-arc" aria-hidden="true">{Array.from({length:10},(_,i)=><i key={i} style={{'--n':i}}/>)}</div>
      <Link className="cd-link" to="/codic"><ArrowLeft size={16} /> Codic</Link>
      {isPending ? <p role="status">Loading profile…</p> :
        error?.status === 404 ? <p role="status">Profile unavailable.</p> :
        error || !profile ? <p role="alert">Could not load this profile. <button className="cd-link" onClick={() => refetch()}>Retry</button></p> :
        <><Avatar profile={profile} /><h1>{profile.name}</h1><p>@{profile.username}</p><Link className="cd-button" to="/codic">Explore Codic <ArrowUpRight size={14}/></Link></>}
    </article>
  </div>
}
