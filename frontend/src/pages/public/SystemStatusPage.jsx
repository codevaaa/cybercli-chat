import {useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import api from '../../lib/api'
import {Atlas,Group,Paths} from './Atlas'

function useSnapshot(path){
  return useQuery({queryKey:['service-directory',path],queryFn:async({signal})=>(await api.get(path,{signal})).data,
    staleTime:55000,refetchInterval:60000,refetchIntervalInBackground:false,retry:1})
}
const readable = value => String(value||'unknown').replaceAll('_',' ')
const latency = value => Number.isFinite(value) ? value+' ms' : '—'

export default function SystemStatusPage(){
  const health=useSnapshot('/status')
  const catalog=useSnapshot('/models')
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState('All')
  const data=health.data
  const providers=(data?.clusters||[]).map(p=>({...p,models:(catalog.data?.models||[]).filter(m=>[p.provider,p.name].some(name=>name.toLowerCase()===m.provider?.toLowerCase()))}))
  const matches=providers.filter(p=> (filter==='All'||(filter==='Configured'?p.configured===true:p.status==='degraded')) &&
    [p.name,p.provider,...p.models.flatMap(m=>[m.name,m.id])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const busy=health.isFetching||catalog.isFetching
  return <Atlas category="Operations / Service health" title="Providers & status" art="stack" path="/status"
    summary="Check the services behind a conversation, find a model and see when its provider last responded."
    actions={[['Model catalog','/models'],['Get help','/help']]}>
    <Group title="Automatic model routing">
      <div role="status">
        {catalog.isError ? 'Model catalog unavailable. Refresh to check routing.' :
          !Array.isArray(catalog.data?.routing?.automatic) ? 'Checking configuration…' :
          catalog.data.routing.automatic.length ? <>
            <strong>Default · {catalog.data.routing.defaultModel}</strong>
            <p>{catalog.data.routing.automatic.length} automatic routes configured. A live reply has not been verified by this check.</p>
          </> : catalog.data.routing.status === 'unavailable' ? <>
            <strong className="at-note">Automatic routing paused</strong>
            <p>Recent test requests failed. Choose another provider manually while the service checks for recovery.</p>
          </> : <>
            <strong className="at-note">No automatic model is configured</strong>
            <p>Choose a connected provider manually. Administrators can enable an eligible free model in the server environment and verify it with a test prompt.</p>
          </>}
      </div>
    </Group>
    <Group title="Infrastructure">
      <div role="status">{health.isError?'Refresh failed. Any visible readings are from the last successful check.':data?
        'Checked '+new Date(data.timestamp).toLocaleString()+' · '+(data.overall==='unknown'?'End-to-end health unverified':readable(data.overall)):'Checking services…'}</div>
      <div className="at-tabs"><button disabled={busy} onClick={()=>{health.refetch();catalog.refetch()}}>{busy?'Checking…':'Refresh'}</button><small>Results cached for one minute</small></div>
      {Object.entries(data?.infrastructure||{}).map(([key,value])=><div className="at-row" key={key}>
        <strong>{{api:'Codeva API',mongodb:'Database',supabase:'Account services'}[key]||key}</strong>
        <span className={value.status==='operational'?'at-good':'at-note'}>{readable(value.status)}</span><code>{latency(value.latency)}</code>
      </div>)}
    </Group>
    <Group title="Provider directory" id="providers">
      <p>These checks request model lists. A reachable list does not verify chat generation, billing access or the availability of an individual model.</p>
      <div className="at-tabs">{['All','Configured','Degraded'].map(f=><button key={f} aria-pressed={filter===f} onClick={()=>setFilter(f)}>{f}</button>)}
        <input type="search" aria-label="Find a provider or model" placeholder="Search by provider or model ID" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      {catalog.isError&&<p role="alert">Model list unavailable. Try refreshing.</p>}
      {data&&!matches.length&&<p>No providers match these filters.</p>}
      {matches.map(p=><details key={p.provider}><summary>{p.name} · <span className={p.probe==='model_catalog_reachable'?'at-good':'at-note'}>{p.configured===false?'Not configured':readable(p.probe)}</span> · {latency(p.latency)}</summary>
        <p>{p.type} · {readable(p.reason)}</p>
        {p.models.map(m=><div className="at-row" key={m.id}><b>{m.name}</b><code>{m.id}</code><small>{m.tier}</small></div>)}
        {!p.models.length&&<p>No matching public models listed.</p>}
      </details>)}
    </Group>
    <Group title="If a request fails"><Paths items={[['Check the model','Confirm the selected ID and account access in the playground.','/playground'],['Check usage','Review your plan before retrying a rate-limited request.','/settings/usage'],['Contact support','Include the time, model and error code. Leave out API keys.','/contact']]}/></Group>
  </Atlas>
}
