import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Laptop, LogOut, RefreshCw, ShieldCheck, MessageSquare, Pencil, Trash2 } from 'lucide-react'
import { useAuthStore } from '@stores/authStore'
import { useCodicData, codicRequest } from '@lib/codicAccount'
import { ProfileSummary } from './CodicProfile'
import './codicAccount.css'

const format = value => value.toLocaleString('en-US')
const dateLabel = date => new Date(date).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const ranges = { Today: 1, '7 days': 7, '30 days': 30, '90 days': 90 }

function Segments({ name, choices, value, onChange }) {
  return <div className="cd-segments" role="group" aria-label={name}>
    {Object.entries(choices).map(([label, id]) =>
      <button type="button" key={id} onClick={() => onChange(id)} aria-pressed={value === id}>{label}</button>)}
  </div>
}

function Chart({ report }) {
  const [hover, setHover] = useState(null)
  const byDate = new Map(report.daily.map(row => [row.date, row]))
  const end = Date.parse(report.through || new Date().toISOString().slice(0, 10))
  const series = Array.from({ length: report.days }, (_, index) => {
    const date = new Date(end - (report.days - 1 - index) * 86_400_000).toISOString().slice(0, 10)
    const day = byDate.get(date)
    return { date, tokens: day ? day.inputTokens + day.outputTokens : 0, requests: day?.requests || 0 }
  })
  const max = Math.max(1, ...series.map(day => day.tokens))
  const selected = series[hover] || series.at(-1)
  const summary = row => dateLabel(row.date) + ' · ' + format(row.tokens) + ' tokens · ' + format(row.requests) + (row.requests === 1 ? ' request' : ' requests')
  return <figure className="cd-chart">
    <figcaption aria-live="polite">{summary(selected)}</figcaption>
    <input className="cd-scrub" aria-label="Inspect daily usage" type="range" min="0" max={series.length-1} value={hover??series.length-1}
      aria-valuetext={summary(selected)} onChange={e=>setHover(Number(e.target.value))}/>
    <div className="cd-bars" onPointerLeave={() => setHover(null)} aria-hidden="true">
      {series.map((day, index) => <div key={day.date} onPointerEnter={() => setHover(index)} onPointerDown={() => setHover(index)}>
        <span data-selected={day === selected} style={{ height: (day.tokens * 100 / max) + '%' }} />
      </div>)}
    </div>
    <div className="cd-axis"><span>{dateLabel(series[0].date)}</span><span>{dateLabel(series.at(-1).date)} UTC</span></div>
  </figure>
}

function Breakdown({ report }) {
  const [group, setGroup] = useState('Model')
  const { inputTokens, outputTokens, requests } = report.totals
  const total = inputTokens + outputTokens
  const providers = new Map()
  for (const { provider, tokens, requests } of report.providerDays) {
    const row = providers.get(provider) || { provider, tokens: 0, requests: 0 }
    row.tokens += tokens
    row.requests += requests
    providers.set(provider, row)
  }
  const rows = group === 'Model' ? report.byModel :
    group === 'Provider' ? [...providers.values()].sort((a, b) => b.tokens - a.tokens) :
      report.daily.map(day => ({ ...day, tokens: day.inputTokens + day.outputTokens })).sort((a, b) => b.date.localeCompare(a.date))
  return <>
    <div className="cd-overview">
      <div>
        <p>Processed tokens</p>
        <strong>{format(total)}</strong>
        <dl>
          <dt>Input</dt><dd>{format(inputTokens)}</dd>
          <dt>Output</dt><dd>{format(outputTokens)}</dd>
          <dt>Requests</dt><dd>{format(requests)}</dd>
        </dl>
      </div>
      {requests > 0 && report.days > 1 ? <Chart report={report} /> :
        <p className="cd-blank">{requests ? 'Tokens processed today in UTC.' : 'No requests recorded for this period.'}</p>}
    </div>
    {requests > 0 && <>
      <div className="cd-toolbar">
        <h2>Breakdown</h2>
        <Segments name="Group by" choices={{ Model: 'Model', Provider: 'Provider', Day: 'Day' }} value={group} onChange={setGroup} />
      </div>
      <div className="cd-scroll"><table>
        <thead><tr><th>{group === 'Day' ? 'Day (UTC)' : group}</th><th>Requests</th><th>Share</th><th>Tokens</th></tr></thead>
        <tbody>{rows.map(row => {
          const share = total ? 100 * row.tokens / total : 0
          return <tr key={JSON.stringify([row.date, row.model, row.provider])}>
            <th scope="row">{row.date ? dateLabel(row.date) : row.model || row.provider || 'Unknown'}
              {group === 'Model' && <small>{row.provider}</small>}
              <span style={{ width: share + '%' }} />
            </th>
            <td>{format(row.requests)}</td><td>{share.toFixed(1)}%</td><td>{format(row.tokens)}</td>
          </tr>
        })}</tbody>
      </table></div>
    </>}
  </>
}

function Usage({ session, account }) {
  const [days, setDays] = useState(30)
  const [scope, setScope] = useState('account')
  const direct=scope==='direct'
  const [clearing,setClearing]=useState(false)
  const [failed,setFailed]=useState(false)
  const query = useCodicData(session, direct?'/codic/direct-usage?days='+days:'/coder/usage?days=' + days + '&scope=' + scope, { refresh: true })
  const clear=async()=>{
    if(!window.confirm('Delete all synced custom provider usage for this account? Future reports will still sync until disabled in Codic.')) return
    setClearing(true)
    setFailed(false)
    try{
      await codicRequest('/codic/direct-usage',{session,method:'DELETE'})
      await query.refetch()
    }catch{setFailed(true)}
    finally{setClearing(false)}
  }
  const report = query.data
  const refresh = () => {
    void query.refetch()
    void account.refetch()
  }
  return <section aria-labelledby="cd-usage">
    <div className="cd-toolbar">
      <h2 id="cd-usage">Usage</h2>
      <button className="cd-button" aria-label="Refresh usage" onClick={refresh} disabled={query.isFetching}><RefreshCw size={15}/></button>
    </div>
    <div className="cd-toolbar">
      <Segments name="Usage source" choices={{ 'All products': 'account', Codic: 'codic', 'Custom APIs':'direct' }} value={scope} onChange={setScope} />
      <Segments name="Time period" choices={ranges} value={days} onChange={setDays} />
    </div>
    <p>{direct?'Optional desktop reports for the last 90 days. Only synced calls with provider token counts appear here. These reports do not affect Codeva credits. Enable syncing in Codic under Settings → Providers → Edit provider.':
      scope === 'codic' ? 'Codic API requests since source tracking began. Earlier usage appears under All products.' :
      'Metered requests across your Codeva account, including Codic. Direct provider reports are separate.'}</p>
    {direct && !!report?.totals?.requests && <button className="cd-link" disabled={clearing} onClick={clear}>Clear synced usage</button>}
    {direct && failed && <p role="alert">Could not clear reports. Try again.</p>}
    {query.isPending ? <p className="cd-blank" role="status">Loading usage…</p> :
      query.isError || !report?.totals || !Array.isArray(report.daily) || !Array.isArray(report.byModel) || !Array.isArray(report.providerDays) ?
        <p role="alert" className="cd-blank">Could not load usage. <button className="cd-link" onClick={refresh}>Retry</button></p> :
      (report.scope || 'account') !== scope ?
        <p role="alert" className="cd-blank">This server does not support filtering by product yet.</p> :
        <Breakdown key={scope + days} report={report}/>}
  </section>
}

function Quota({ account }) {
  const quota = account.data?.limits?.monthlyTokens
  if (account.isPending) return <p role="status">Checking your plan…</p>
  if (account.isError || !quota) return <p role="alert">Could not load your plan. <button className="cd-link" onClick={() => account.refetch()}>Retry</button></p>
  return <div className="cd-plan">
    <h2>Monthly allowance</h2>
    <p>{account.data.user.plan} plan · All products</p>
    {quota.limit !== null && <progress aria-label="Monthly tokens used" max={quota.limit || 1} value={quota.used} />}
    <strong>{format(quota.used)} {quota.limit == null ? 'tokens used' : 'of ' + format(quota.limit) + ' tokens used'}</strong>
    {quota.resetsAt && <p>Resets {dateLabel(quota.resetsAt)} UTC</p>}
  </div>
}

function SignInLinks({ session }) {
  const { data, isError, isPending, refetch } = useCodicData(session, '/codic/auth-handoffs', { refresh: true })
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const cancel = async () => {
    setBusy(true)
    try {
      const result = await codicRequest('/codic/auth-handoffs', { session, method:'DELETE' })
      setFeedback(result.cancelled ? 'Pending links cancelled.' : 'Links expired or already used.')
      await refetch()
    } catch { setFeedback('Could not cancel sign-in links. Try again.') }
    finally { setBusy(false) }
  }
  return <div className="cd-links">
    <p>Unused desktop links expire in two minutes. Cancelling leaves signed-in devices connected.</p>
    {isPending ? <p role="status">Checking links…</p> :
      isError || !Number.isInteger(data?.pending) ? <button className="cd-link" onClick={()=>refetch()}>Retry sign-in check</button> :
      data.pending ? <button className="cd-button" disabled={busy} onClick={cancel}>Cancel pending links ({data.pending})</button> :
      <p>No pending links.</p>}
    {feedback && <p role="status">{feedback}</p>}
  </div>
}

function DeviceRow({ session, device, refetch }) {
  const [mode,setMode] = useState('')
  const [name,setName] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const title=device.display_name || device.platform
  const open = action => { setMode(action); setName(title); setError('') }
  const submit = async event => {
    event.preventDefault()
    if (busy) return
    if (mode==='rename' && !name.trim()) return setError('Enter a device name.')
    setBusy(true)
    try {
      const operation=mode==='rename'?{ body:{ displayName:name.trim() } }:{ method:'DELETE' }
      await codicRequest('/codic/devices/'+encodeURIComponent(device.device_id), { session, ...operation })
      await refetch()
      open('')
    } catch (reason) {
      if (reason.status===404) await refetch()
      setError(reason.status===400 ? reason.message : 'Could not update this device. Try again.')
    } finally { setBusy(false) }
  }
  return <li>
    <Laptop size={18}/>
    <div><strong>{title}</strong>
      <p>{[device.platform,device.app_version,device.last_seen_at && 'Last seen '+dateLabel(device.last_seen_at)].filter(Boolean).join(' · ')}</p>
      {!mode ? <div className="cd-row-actions">
        <button aria-label={'Rename '+title} onClick={()=>open('rename')}><Pencil size={13}/> Rename</button>
        <button aria-label={'Remove '+title} onClick={()=>open('remove')}><Trash2 size={13}/> Remove</button>
      </div> : <form onSubmit={submit} onKeyDown={e=>{if(e.key==='Escape' && !busy) open('')}}>
        {mode==='rename' ? <input aria-label="Device name" value={name} maxLength={80} required autoFocus disabled={busy}
          onChange={e=>{setName(e.target.value);setError('')}}/> :
          <p>Remove this device? It will need to sign in again to access Codeva.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="cd-row-actions">
          <button type="button" disabled={busy} onClick={()=>open('')}>Cancel</button>
          <button className="cd-button" disabled={busy} type="submit">{mode==='rename'?'Save name':'Confirm removal'}</button>
        </div>
      </form>}
    </div>
  </li>
}

function DeviceActivity({session, refreshDevices}) {
  const {data, isPending, isError, refetch} = useCodicData(session, '/codic/device-activity', {refresh:true})
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  async function revokeOthers() {
    if (busy) return
    setBusy(true)
    try {
      const result = await codicRequest('/codic/devices', { session, method:'DELETE' })
      if (!Number.isInteger(result?.removed)) throw Error()
      setMessage(result.removed === 1 ? 'Signed out one desktop.' : 'Desktops signed out · ' + result.removed)
      setConfirming(false)
      await Promise.all([refreshDevices(),refetch()])
    } catch {
      setMessage('Could not confirm sign-out. Refresh the device list before trying again.')
    } finally { setBusy(false) }
  }
  return <div className="cd-activity">
    <h3>Recent device activity</h3>
    <p>Latest check-in and removal for each desktop. Times use your local time zone.</p>
    {isPending ? <p role="status">Loading activity…</p> :
      isError || !Array.isArray(data?.activity) ? <p role="alert">Activity unavailable. <button className="cd-link" onClick={()=>refetch()}>Retry</button></p> :
      data.activity.length === 0 ? <p>No recent desktop activity.</p> :
      <ol>{data.activity.map((entry,index)=><li key={index}>
        <span><strong>{entry.device}</strong> · {entry.kind === 'removed' ? 'Signed out' : 'Last seen'}</span>
        <time dateTime={entry.at}>{new Date(entry.at).toLocaleString()}</time>
      </li>)}</ol>}
    {confirming ? <div>
      <p>All registered Codic desktops will need to sign in again. This website session stays signed in. Local files remain on each computer.</p>
      <div className="cd-row-actions">
        <button disabled={busy} onClick={revokeOthers}>{busy ? 'Signing out…' : 'Confirm desktop sign-out'}</button>
        <button disabled={busy} onClick={()=>setConfirming(false)}>Cancel</button>
      </div>
    </div> : <button className="cd-link" onClick={()=>{setMessage(''); setConfirming(true)}}>Sign out all desktops</button>}
    {message && <p role="status">{message}</p>}
  </div>
}

function Devices({ session }) {
  const [activity,setActivity]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const { data, isPending, isError, refetch } = useCodicData(session, '/codic/devices', { refresh: true })
  return <div className="cd-devices">
    <h2>Registered devices</h2>
    {isPending ? <p role="status">Loading devices…</p> :
      isError || !Array.isArray(data?.devices) ? <p role="alert">Could not load devices. <button className="cd-link" onClick={() => refetch()}>Retry</button></p> :
      !data.devices.length ? <p>Sign in to Codic desktop to register a device.</p> :
        <ul>{data.devices.map(device => <DeviceRow key={device.device_id} device={device} session={session} refetch={refetch}/>)}</ul>}
    <button className="cd-button cd-access" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      <ShieldCheck size={16}/> {expanded?'Hide sign-in links':'Review sign-in links'}
    </button>
    {expanded && <SignInLinks session={session}/>}
    <button className="cd-button cd-access" aria-expanded={activity} onClick={()=>setActivity(!activity)}>
      <Laptop size={16}/> {activity?'Hide activity':'Review device activity'}
    </button>
    {activity && <DeviceActivity session={session} refreshDevices={refetch}/>}
  </div>
}

function Dashboard({ session, signOut }) {
  const account = useCodicData(session, '/coder/account', { refresh: true })
  return <div className="cd-account"><div className="cd-content">
    <nav aria-label="Codic account"><Link to="/codic"><ArrowLeft size={16} /> Codic</Link>
      <Link className="cd-chat-link" to="/chat"><MessageSquare size={15}/> Open chat</Link>
      <button type="button" onClick={() => signOut()}><LogOut size={15}/> Sign out</button></nav>
    {account.error?.status === 401 ? <p role="alert">Your session expired. Sign out and sign in again.</p> :
    <div className="cd-grid">
      <header className="cd-page-title">
        <div><span>Codic / Account</span><h1>Workspace overview</h1></div>
        <div className="cd-sculpture" aria-hidden="true">{Array.from({length:13},(_,i)=><i key={i} style={{'--n':i}}/>)}</div>
      </header>
      <Usage session={session} account={account} />
      <aside aria-label="Your account">
        <ProfileSummary session={session} />
        <Quota account={account} />
        <Devices session={session} />
      </aside>
    </div>}
  </div></div>
}

export default function CodicAccountPage() {
  const { session, signOut } = useAuthStore()
  return session?.user?.id && <Dashboard key={session.user.id} session={session} signOut={signOut} />
}
