import { useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { useAuthStore } from '@stores/authStore.js'
import WorkspaceBar from './WorkspaceBar'
import api from '../../lib/api'
import './directory.css'
import './usage.css'

const count = n => n.toLocaleString()
const dateLabel = date => new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})
function Activity({ rows, days }) {
  const [metric, setMetric] = useState('Replies')
  const [filter, setFilter] = useState('')
  const options = [...new Set(rows.map(r=>r.model))].sort()
  const active = options.includes(filter) ? filter : ''
  const dates = new Map()
  const models = new Map()
  const today = new Date()
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = new Date(today.getTime() - offset * 86400000).toISOString().slice(0,10)
    dates.set(date, { date, Replies:0, Input:0, Output:0 })
  }
  const total = { replies:0, input:0, output:0, measured:0 }
  for (const row of rows) {
    const day = dates.get(row.date)
    if ((active && row.model !== active) || !day) continue
    day.Replies += row.requests
    day.Input += row.tokens_in
    day.Output += row.tokens_out
    const summary = models.get(row.model) || { replies:0, input:0, output:0, measured:0 }
    for (const group of [summary, total]) {
      group.replies += row.requests
      group.input += row.tokens_in
      group.output += row.tokens_out
      group.measured += row.measured || 0
    }
    models.set(row.model, summary)
  }
  if (!total.replies && !active) return <article>No saved replies in this period. <Link to="/chat">Start a chat</Link></article>
  const activity = [...dates.values()]
  const peak = activity.reduce((a,b)=>a.Replies>=b.Replies?a:b)
  const report = {days, timeZone:'UTC',model:active||null,total,activity,models:Object.fromEntries(models)}
  return <>
    <div className="cv-usage-row usage-filter">
      <label>Model <select aria-label="Filter usage by model" value={active} onChange={e=>setFilter(e.target.value)}>
        <option value="">All models</option>{options.map(name=><option key={name}>{name}</option>)}
      </select></label>
      <a download={'codeva-usage-'+days+'d.json'} href={'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(report,null,2))}>Download JSON ↓</a>
    </div>
    <article>
      <div className="cv-counts">
        <div>Saved replies<strong>{count(total.replies)}</strong></div>
        <div>Input tokens<strong>{total.measured ? count(total.input) : '—'}</strong></div>
        <div>Output tokens<strong>{total.measured ? count(total.output) : '—'}</strong></div>
      </div>
      <div className="cv-usage-row">
        <h2>Daily activity</h2>
        <select aria-label="Chart metric" value={metric} onChange={e=>setMetric(e.target.value)}>
          <option>Replies</option><option disabled={!total.measured}>Tokens</option>
        </select>
      </div>
      <ResponsiveContainer width="100%" height={230}>
        <BarChart data={activity}>
          <XAxis dataKey="date" tickFormatter={dateLabel} minTickGap={22} tickLine={false} stroke="currentColor" fontSize={11}/>
          <YAxis width={42} allowDecimals={false} tickFormatter={n=>Intl.NumberFormat('en',{notation:'compact'}).format(n)} axisLine={false} tickLine={false} stroke="currentColor" fontSize={11}/>
          <Tooltip labelFormatter={dateLabel} cursor={{fill:'#d977571c'}} contentStyle={{background:'var(--bg-secondary)',borderRadius:12,border:'1px solid var(--border-medium)'}}/>
          {metric==='Replies' ? <Bar dataKey="Replies" fill="#dc805d" radius={[5,5,0,0]} /> :
            <><Bar stackId="tokens" dataKey="Input" fill="#da7858"/><Bar stackId="tokens" dataKey="Output" fill="#79aea3" radius={[4,4,0,0]}/></>}
        </BarChart>
      </ResponsiveContainer>
      <div className="usage-insights"><span><strong>{activity.filter(day=>day.Replies>0).length}</strong> active days</span>
        <span>Peak day <strong>{dateLabel(peak.date)}</strong> · {count(peak.Replies)} replies</span>
        <span>Token coverage <strong>{Math.round(100*total.measured/total.replies)}%</strong></span></div>
      <p>Days use UTC. Providers reported tokens for {count(total.measured)} of {count(total.replies)} replies.</p>
    </article>
    <article>
      <h2>By model</h2>
      <table><thead><tr><th>Model</th><th>Replies</th><th>Tokens</th></tr></thead>
        <tbody>{[...models].sort((a,b)=>b[1].replies-a[1].replies).map(([model,item])=>
          <tr key={model}><th scope="row">{model}<span className="usage-line" style={{width:(item.replies/total.replies*100)+'%'}}/></th><td>{count(item.replies)}</td><td>{item.measured ? count(item.input + item.output) : '—'}</td></tr>)}</tbody>
      </table>
    </article>
  </>
}

export default function UsagePage() {
  return <main className="cv-directory"><WorkspaceBar/><UsagePanel standalone/></main>
}

export function UsagePanel({standalone = false}) {
  const userId = useAuthStore(s=>s.user?.id)
  const [days, setDays] = useState(28)
  const balance = useQuery({
    queryKey:['usageBalance',userId],
    queryFn:async ({signal})=>(await api.get('/usage',{signal})).data,
    enabled:Boolean(userId), retry:1, staleTime:30000,
  })
  const quota = balance.data
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey:['usageHistory',userId,days],
    queryFn:async ({signal})=>{
      const {data} = await api.get('/usage/history',{params:{days},signal})
      if (!Array.isArray(data?.history)) throw new Error('Missing history')
      return data.history
    },
    enabled:Boolean(userId), retry:1,
  })
  return <div className="cv-usage">
    <section aria-label="Chat activity">
      {standalone ? <><small>Workspace / Analytics</small><h1>Chat usage</h1></> : <h2>Chat usage</h2>}
      <div className="cv-usage-row">
        <div><Link to="/codic/account">Codic usage ↗</Link><Link to="/settings/api-keys">API keys ↗</Link></div>
        <div>{[7,28,90].map(n=><button key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} days</button>)}
        <button disabled={isFetching || balance.isFetching} aria-label="Refresh usage" onClick={()=>{refetch(); balance.refetch()}}><RefreshCw size={15}/></button></div>
      </div>
      {quota?.monthly_token_limit > 0 && <div className="my-5 rounded-2xl border border-white/10 p-5">
        <div className="flex flex-wrap justify-between gap-2">
          <strong className="capitalize">{quota.current_plan} · Monthly tokens</strong>
          <span>{count(quota.monthly_tokens_remaining)} of {count(quota.monthly_token_limit)} left</span>
        </div>
        <progress aria-label="Tokens used this month" className="my-3 h-2 w-full accent-[#D97757]"
          max={quota.monthly_token_limit} value={quota.tokens_used_this_month}/>
        <div className="flex flex-wrap justify-between gap-2 text-sm opacity-80">
          <span>{quota.rate_limit_remaining} of {quota.rate_limit_total} web requests left this hour</span>
          {quota.resets_at && <span>Resets {dateLabel(quota.resets_at)} UTC</span>}
        </div>
        <p className="mt-3 text-xs opacity-70">Includes Codic and voice chat. Tokens are estimated when the provider omits usage.</p>
      </div>}
      {balance.isError && <p role="status">Token balance unavailable. Refresh to try again.</p>}
      {isError && <p role="alert">Unable to refresh usage. <button onClick={()=>refetch()}>Retry</button></p>}
      {data ? <Activity key={days} rows={data} days={days}/> : isFetching && <p role="status">Loading usage…</p>}
    </section>
  </div>
}
