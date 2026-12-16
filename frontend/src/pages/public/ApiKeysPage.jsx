import {useState} from 'react'
import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {KeyRound, Copy, Plus, ArrowUpRight, RefreshCw, Trash2, ShieldCheck} from 'lucide-react'
import {useAuthStore} from '@stores/authStore'
import api from '../../lib/api'
import SEOHead from '@components/seo/SEOHead'
import './keyVault.css'

const date=value=>value?new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Never'

export default function ApiKeysPage({embedded=false}) {
  const owner=useAuthStore(s=>s.accountReady?s.user?.id:null)
  return <KeyVault key={owner} owner={owner} embedded={embedded}/>
}

function KeyVault({owner,embedded}) {
  const Container=embedded?'div':'main'
  const [search,setSearch]=useState('')
  const [name,setName]=useState('')
  const [secret,setSecret]=useState('')
  const [copied,setCopied]=useState(false)
  const [busy,setBusy]=useState(false)
  const [confirm,setConfirm]=useState(null)
  const [error,setError]=useState('')
  const keys=useQuery({
    queryKey:['key-vault',owner],enabled:Boolean(owner),retry:1,gcTime:0,
    queryFn:async({signal})=>{
      const {data}=await api.get('/api-keys',{signal})
      if(!Array.isArray(data))throw new Error()
      return data.map(({key,...meta})=>({...meta,mask:'•••• '+String(key||'').slice(-4)}))
    }
  })
  const list=keys.data||[]
  const filtered=list.filter(k=>(k.name+' '+k.mask).toLowerCase().includes(search.trim().toLowerCase()))
  const create=async e=>{
    e.preventDefault()
    if(busy||secret||!name.trim())return
    setBusy(true);setError('');setConfirm(null)
    try{
      const {data}=await api.post('/api-keys',{name:name.trim()})
      if(!data?.key)throw new Error()
      setName('');setSecret(data.key);setCopied(false);setSearch('')
      await keys.refetch()
    }catch(e){setError(e.response?.status===409?'Revoke an existing key before creating another.':'Could not create a key. Refresh the list before trying again.')}
    finally{setBusy(false)}
  }
  const revoke=async id=>{
    if(busy||id!==confirm)return
    setBusy(true);setError('')
    try{
      await api.delete('/api-keys/'+encodeURIComponent(id))
      setConfirm(null)
      await keys.refetch()
    }catch{setError('Could not revoke this key. Check your connection and retry.')}
    finally{setBusy(false)}
  }
  const copy=async()=>{
    try{await navigator.clipboard.writeText(secret);setCopied(true)}
    catch{setError('Clipboard unavailable. Select and copy your key manually.')}
  }
  return <Container className={embedded?'kv-wrap kv-embedded':'kv-wrap'}>
    {!embedded&&<SEOHead title="API keys · Codeva" path="/api-keys"/>}
    <nav><Link to="/developers">Developers</Link><Link to="/api-reference">API reference <ArrowUpRight size={14}/></Link><Link to="/playground">Playground <ArrowUpRight size={14}/></Link></nav>
    {!embedded&&<header><KeyRound size={30}/><h1>API keys</h1><p>Give each integration its own key so you can rotate access independently.</p></header>}
    {!owner?<section><h2>Connect your account</h2><p>Sign in to manage keys for the CLI, your editor and server applications.</p>
      <nav><Link className="kv-primary" to="/auth/login?next=%2Fapi-keys">Sign in</Link><Link to="/auth/signup?next=%2Fapi-keys">Create account</Link></nav>
    </section>:<>
    {error&&<p role="alert">{error}</p>}
    <div className="kv-grid">
      <aside>
        {secret?<section><h2>Save your key now</h2><p>You can only view this key once. Keep it in a secure secret store.</p>
          <code>{secret}</code>
          <button className="kv-primary" onClick={copy}><Copy size={16}/>{copied?'Copied':'Copy key'}</button>
          <button onClick={()=>{setSecret('');setError('')}}>Dismiss key</button>
        </section>:<form onSubmit={create}><h2>New key</h2>
          <label>Key name<input required maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Staging server"/></label>
          <button disabled={busy||!name.trim()||list.length>=25||keys.isPending||keys.isError} className="kv-primary"><Plus size={16}/>Create key</button>
          {list.length>=25&&<p>Revoke a key to free a slot.</p>}
        </form>}
        <div className="kv-note"><ShieldCheck size={20}/><p>Never embed keys in browser code or commit them to a repository. Replace a compromised key immediately.</p></div>
      </aside>
      <section>
        <div className="kv-row"><h2>Access inventory</h2><button disabled={keys.isFetching||busy} onClick={()=>keys.refetch()}><RefreshCw size={14}/> Refresh</button></div>
        {keys.isError?<p role="alert">Could not load your keys. Try refreshing.</p>:keys.isPending?<p role="status">Loading keys…</p>:<>
          <p>{list.length} of 25 keys · {list.reduce((sum,k)=>sum+(Number(k.usage_count)||0),0).toLocaleString()} recorded uses</p>
          <input type="search" aria-label="Find key" placeholder="Search name or last four characters" value={search} onChange={e=>{setSearch(e.target.value);setConfirm(null)}}/>
          {!filtered.length&&<p>{list.length?'No matching keys.':'No active API keys found.'}</p>}
          {filtered.map(k=><article key={k._id}>
            <div className="kv-row"><h3>{k.name}</h3><small>{k.is_active===false?'Inactive':'Active'} · {k.mask}</small></div>
            <p>Created {date(k.created_at)} · Last used {date(k.last_used_at)} · {k.usage_count||0} uses</p>
            {confirm===k._id?<div><p>Revoke this key? Connected apps will lose access immediately.</p>
              <button disabled={busy} className="kv-danger" onClick={()=>revoke(k._id)}>Confirm revocation</button>
              <button disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button></div>:
              <button className="kv-danger" disabled={busy||!!secret} onClick={()=>setConfirm(k._id)}><Trash2 size={14}/> Revoke</button>}
          </article>)}
        </>}
      </section>
    </div></>}
  </Container>
}
