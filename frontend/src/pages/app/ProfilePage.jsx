import {UsagePanel} from './UsagePage'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, CreditCard, Users, Laptop, Pencil, Settings, ChartColumn } from 'lucide-react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useAuthStore } from '@stores/authStore.js'
import WorkspaceBar from './WorkspaceBar'
import api from '../../lib/api.js'
import './directory.css'
import './profile.css'

const destinations = [
  ['/codic/account', 'Codic account', Laptop],
  ['/app/org', 'Organizations', Users],
  ['#profile-usage', 'View usage below', ChartColumn],
  ['/settings/billing', 'Billing & plan', CreditCard],
  ['/settings', 'Account settings', Settings],
]

function NameEditor({ name, onSynced }) {
  const updateName = useAuthStore(s => s.updateName)
  const [draft, setDraft] = useState(null)
  const trigger = useRef(null)
  function close() {
    setDraft(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }
  const save = useMutation({
    mutationFn: async value => {
      const result = await updateName(value)
      if (!result?.success) throw new Error(result?.error || 'Unable to save your name. Please try again.')
      try {
        await api.patch('/settings', {display_name:value})
        onSynced(value)
      } catch {
        throw new Error('Sign-in name saved. Could not sync your chat name. Retry saving.')
      }
    },
    onSuccess: close,
  })
  if (draft === null) return <>
    <button ref={trigger} onClick={() => {save.reset(); setDraft(name)}}>
      <Pencil size={15} aria-hidden /> Edit display name
    </button>
    {save.isSuccess && <p role="status">Display name saved.</p>}
  </>
  return <form onSubmit={event => {
    event.preventDefault()
    if (draft.trim() && (draft.trim() !== name || save.isError) && !save.isPending) save.mutate(draft.trim())
  }} onKeyDown={event => { if (event.key === 'Escape' && !save.isPending) close() }}>
    <label htmlFor="profile-name">Display name</label>
    <input id="profile-name" autoFocus required maxLength={60} autoComplete="nickname"
      value={draft} disabled={save.isPending}
      onChange={event => {setDraft(event.target.value); if (save.isError) save.reset()}} />
    {save.isError && <p role="alert">{save.error.message}</p>}
    {!draft.trim() && <p role="alert">Enter a display name.</p>}
    <button type="submit" disabled={!draft.trim() || (draft.trim() === name && !save.isError) || save.isPending}>
      {save.isPending ? 'Saving…' : 'Save'}
    </button>
    <button type="button" disabled={save.isPending} onClick={close}>Cancel</button>
  </form>
}

export default function ProfilePage() {
  const user = useAuthStore(s => s.user)
  const {data:displayName,refetch:syncName} = useQuery({
    queryKey:['profileDisplayName',user?.id],
    queryFn: async ({signal}) => (await api.get('/settings',{signal})).data?.display_name || '',
    enabled:Boolean(user?.id),
  })
  const name = displayName || String(user?.user_metadata?.name || '').trim() || user?.email?.split('@')[0] || 'User'
  const initials = name.split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(word => Array.from(word)[0]).join('').toUpperCase()
  const joined = new Date(user?.created_at)
  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['profileStats', user?.id],
    enabled: Boolean(user?.id),
    queryFn: async ({signal}) => {
      const {data} = await api.get('/auth/me/stats', {signal})
      if (![data?.messagesSent, data?.threadsCreated].every(n => Number.isSafeInteger(n) && n >= 0)
        || typeof data.plan !== 'string' || !data.plan.trim()) throw new Error('Invalid profile stats')
      return data
    },
    staleTime: 60_000,
    retry: 1,
  })
  return <main className="cv-directory cv-account-home">
    <WorkspaceBar/>
    <div className="cv-profile-content cv-profile">
      <section aria-label="Your profile">
        <div className="cv-profile-cover" aria-hidden="true">
          {[0,1,2,3,4,5,6,7].map(i => <i key={i} style={{'--ring': i}}/>)}
        </div>
        <div className="cv-profile-identity">
          <div aria-hidden="true" className="cv-profile-avatar">{initials || 'U'}</div>
          <h1>{name}</h1>
          {user?.email && <p>{user.email}</p>}
          <NameEditor key={user?.id} name={name} onSynced={()=>void syncName()}/>
          {Number.isFinite(joined.valueOf()) && <p className="cv-profile-joined">
            Member since {joined.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </p>}
        </div>
      </section>
      <div>
        <section aria-labelledby="profile-activity">
          <h2 id="profile-activity">Activity</h2>
          {isLoading && <p role="status">Loading activity…</p>}
          {data && <dl>
            <div><dt>Messages sent</dt><dd>{data.messagesSent.toLocaleString()}</dd></div>
            <div><dt>Threads created</dt><dd>{data.threadsCreated.toLocaleString()}</dd></div>
            <div><dt>Plan</dt><dd>{data.plan}</dd></div>
          </dl>}
          {isError && <p role="alert">Could not refresh activity. <button disabled={isFetching} onClick={() => refetch()}>Try again</button></p>}
        </section>
        <nav aria-label="Manage account">
          {destinations.map(([to, label, Icon]) => <Link to={to} key={to} onClick={to.startsWith('#') ? () => document.getElementById('profile-usage')?.focus() : undefined}>
            <Icon size={18} aria-hidden/>{label}<ArrowUpRight size={17} aria-hidden/>
          </Link>)}
        </nav>
      </div>
    </div>
    <div id="profile-usage" tabIndex={-1}>
      <div className="cv-account-label"><span><ChartColumn size={17}/> Activity report</span><Link to="/usage">Full report <ArrowUpRight size={15}/></Link></div>
      <UsagePanel/>
    </div>
  </main>
}
