import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { type Endpoint, type ProviderInput, modelSlug, parseModels } from '../../../shared/providers'
import { Icon } from '../Icon'
import { BrandMark } from '../BrandMark'
import { arrangeModels } from '../composer/modelMenu'
import { Dialog } from '../dialogs/Dialog'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { callAppServer, useAppServerQuery } from '../appServerClient'
import './providers.css'

const presets = [
  ['OpenAI','openai','https://api.openai.com/v1','#1db396'],
  ['CanTrustAI','cantrustai','https://api.cantrustai.xyz/v1','#d97757'],
  ['Claude','claude','https://api.anthropic.com/v1','#da7954'],
  ['Gemini','gemini','https://generativelanguage.googleapis.com/v1beta/openai','#689fff'],
  ['Grok','grok','https://api.x.ai/v1','#ababab'],
  ['Ollama','ollama','http://127.0.0.1:11434/v1','#9fa4ba'],
  ['Custom API Endpoint','custom','','#9362f5']
]
const clean = (e:unknown) => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method .*?: Error: /,'')
const change = (action:string,input:Partial<ProviderInput> & {enabled?:boolean})=>callAppServer<Endpoint>('codic/providers/change',{action,input})
const updated = ()=>window.dispatchEvent(new Event('codic-config-changed'))

function Setup({initial,existing,onClose,onSaved}:{initial?:Endpoint;existing:string[];onClose():void;onSaved(id:string):void}) {
  const [stage,setStage] = useState(initial?1:0)
  const [preset,setPreset]=useState('custom')
  const [input,setInput]=useState<ProviderInput>(()=>({
    syncUsage:initial?.syncUsage===true,
    name:initial?.name??'Custom API Endpoint', id:initial?.id??unique('custom'),
    accent:initial?.accent??'#9362f5', baseURL:initial?.baseURL??'', editing:!!initial,
    models:initial && !initial.discover ? initial.models.map(m=>m.id+(m.context===128000?'':'='+m.context)).join(', ') : ''
  }))
  const [busy,setBusy]=useState(false)
  type Field = 'name'|'id'|'baseURL'|'apiKey'|'models'
  const [error,setError]=useState<{field?:Field;message:string}>()
  const form=useRef<HTMLFormElement>(null)
  const errorId=useId()
  useEffect(()=>{
    form.current?.querySelector<HTMLElement>('[data-start]')?.focus()
  },[stage])
  useEffect(()=>{
    if(!error) return
    const target='[aria-invalid="true"], [role="alert"]'
    form.current?.querySelector<HTMLElement>(target)?.focus()
  },[error])
  const fieldProps=(field:Field)=>({
    name:field,
    'aria-invalid':error?.field===field,
    'aria-describedby':error?.field===field?errorId:undefined
  })
  const feedback=(field?:Field)=>error && error.field===field &&
    <span id={errorId} className="cx-error" role="alert" tabIndex={-1}>{error.message}</span>
  const invalid=(field:Field,message:string)=>setError({field,message})
  const [clearKey,setClearKey]=useState(false)
  function unique(id:string) {
    let i=1
    while(existing.includes(i===1?id:id+'_'+i)) i++
    return i===1?id:id+'_'+i
  }
  const update=(o:Partial<ProviderInput>)=>{
    setInput(prev=>({...prev,...o}))
    if(!error?.field || error.field in o) setError(undefined)
  }
  const submit=async(e:FormEvent)=>{
    e.preventDefault()
    if(busy) return
    if(stage===1) {
      if(!input.name.trim() || /[\x00-\x1f]/.test(input.name)) return invalid('name','Enter a label using visible characters.')
      if(!/^[A-Za-z0-9_-]{1,64}$/.test(input.id)) return invalid('id','Use letters, digits, hyphens or underscores.')
      if(['codeva','constructor','prototype','__proto__'].includes(input.id.toLowerCase())) return invalid('id','This ID is reserved. Choose another ID.')
      if(!initial && existing.includes(input.id)) return invalid('id','This ID is already in use. Try '+unique(input.id.slice(0,60))+'.')
    }
    if(stage<2) {setStage(stage+1);return}
    let url:URL
    try {url=new URL(input.baseURL)} catch {return invalid('baseURL','Enter a complete API base URL, including https:// or http:// for localhost.')}
    const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    if(url.protocol!=='https:' && !(local && url.protocol==='http:')) return invalid('baseURL','Use HTTPS for remote endpoints. HTTP is available for loopback addresses only.')
    if(url.username||url.password||url.search||url.hash) return invalid('baseURL','Remove credentials, query parameters and fragments from the URL.')
    if(initial?.hasKey && initial.baseURL!==url.href.replace(/\/+$/,'') && !clearKey && !input.apiKey?.trim()) return invalid('apiKey','Enter a new key or select Remove stored key for the new URL.')
    if(!clearKey && /[^\x21-\x7e]/.test(input.apiKey?.trim()??'')) return invalid('apiKey','Check the API key for spaces or invalid characters.')
    try {parseModels(input.models)} catch(e){return invalid('models',clean(e))}
    setError(undefined)
    setBusy(true)
    try{
      const saved=await change('save',{...input,apiKey:clearKey?'':input.apiKey?.trim()||undefined})
      onSaved(saved.id)
    } catch(e){setError({message:clean(e)})}
    finally{setBusy(false)}
  }
  return <Dialog title={initial?'Edit provider':'Add provider'} onClose={()=>{if(!busy)onClose()}} wide>
    <form ref={form} className="cx-endpoint" onSubmit={submit} noValidate aria-busy={busy}>
      <button type="button" className="cx-link cx-endpoint-close" aria-label="Close provider setup" disabled={busy} onClick={onClose}><Icon name="close"/></button>
      <p className="cx-muted">Configure a Chat Completions endpoint on this device.</p>
      <ol>{['Provider','Identity','Config'].map((label,i)=><li key={label} aria-current={i===stage?'step':undefined}><b>{i<stage?'✓':i+1}</b>{label}</li>)}</ol>
      <fieldset key={stage} disabled={busy}>
        {stage===0 ? <>
          <legend>Provider</legend>
          <div className="cx-endpoint-choices">
            {presets.map(([name,id,url,accent])=><button key={id} type="button" data-start={preset===id||undefined} aria-pressed={preset===id}
              onClick={()=>{if(id!==preset){setPreset(id);update({name,id:unique(id),baseURL:url,accent,models:'',apiKey:undefined})}}}>
              <i style={{background:accent}}/><strong>{name}</strong>{preset===id && <Icon name="checkCircle"/>}
            </button>)}
          </div>
          <p className="cx-muted">Use your own API access. Subscription sign-ins for other apps are separate. Choose Custom API Endpoint for a compatible local server or gateway.</p>
        </>:stage===1 ? <>
          <label><span>Label<small>Shown in the provider and model lists.</small></span>
            <input className="cx-input" {...fieldProps('name')} aria-label="Label" data-start maxLength={64} value={input.name} onChange={e=>update({name:e.target.value})}/>{feedback('name')}</label>
          <label><span>Instance ID<small>Letters, numbers, hyphens and underscores.</small></span>
            <input className="cx-input" {...fieldProps('id')} aria-label="Instance ID" disabled={!!initial} maxLength={64} value={input.id} onChange={e=>update({id:e.target.value})}/>{feedback('id')}</label>
          <label><span>Accent color<small>A marker for this account.</small></span>
            <input type="color" aria-label="Accent color" value={input.accent} onChange={e=>update({accent:e.target.value})}/></label>
        </>:<>
          <label><span>Base URL<small>Use HTTPS or a local loopback address. Include the API version.</small></span>
            <input className="cx-input" {...fieldProps('baseURL')} aria-label="Base URL" required data-start type="url" maxLength={1000} value={input.baseURL} placeholder="https://example.com/v1" onChange={e=>update({baseURL:e.target.value})}/>{feedback('baseURL')}</label>
          <label><span>API key<small>Encrypted on this device. Leave blank for a service without a key.</small></span>
            <input className="cx-input" {...fieldProps('apiKey')} aria-label="API key" type="password" autoComplete="new-password" disabled={clearKey} maxLength={4096} value={input.apiKey??''} placeholder={initial?.hasKey?'Keep stored key':'Paste API key'} onChange={e=>update({apiKey:e.target.value})}/>{feedback('apiKey')}</label>
          {initial?.hasKey && <label><span>Remove stored key</span><input type="checkbox" checked={clearKey} onChange={e=>{setClearKey(e.target.checked);setError(undefined)}}/></label>}
          <label><span>Models<small>{input.baseURL.startsWith('https://api.cantrustai.xyz/v1')?'Leave blank for the public catalog. The API key is checked on your first chat. Use full IDs like z-ai/glm-5.3-flash.':'Comma-separated IDs. Leave empty to discover models. Context defaults to 128,000 tokens per model.'}</small></span>
            <textarea {...fieldProps('models')} aria-label="Models" className="cx-input" rows={2} value={input.models} placeholder="model-a, model-b=1000000" onChange={e=>update({models:e.target.value})}/>{feedback('models')}</label>
          <label><span>Sync usage to Codeva<small>Share instance ID, model ID, a random request ID and token counts for 90 days. Requires streaming usage support. Offline or missing reports are skipped.</small></span>
            <input type="checkbox" aria-label="Sync usage to Codeva" checked={input.syncUsage} onChange={e=>update({syncUsage:e.target.checked})}/></label>
          <p className="cx-muted">When you select this provider, it receives chat history, attached context and tool results. Its own rates and privacy terms apply.</p>
        </>}
      </fieldset>
      {feedback()}
      <footer><button type="button" className="cx-link" disabled={busy} onClick={()=>{setError(undefined);stage>(initial?1:0)?setStage(stage-1):onClose()}}>{stage>(initial?1:0)?'Back':'Cancel'}</button>
        <button className="cx-button primary" disabled={busy} type="submit">{busy?'Saving…':stage!==2?'Next':initial?'Save changes':'Add instance'}</button></footer>
    </form>
  </Dialog>
}

export function ProviderManager({models}:{models:(id:string)=>ReactNode}) {
  const q=useAppServerQuery<{data:Endpoint[]}>('modelProvider/list',{})
  const prefs=useDesktopSettings()
  const [selection,select]=useState('codeva')
  const [editing,setEditing]=useState<Endpoint|'new'|null>(null)
  const [removing,setRemoving]=useState(false)
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const [tick,setTick]=useState(0)
  const [extra,setExtra]=useState<string|null>(null)
  const [candidate,setCandidate]=useState('')
  const list=q.data?.data.filter(p=>p.id!=='codeva')??[]
  const current=list.find(p=>p.id===selection)
  const active=String(prefs['default-chat-model']??'')
  const choose=(id:string)=>{select(id);setStatus('');setRemoving(false);setExtra(null);setCandidate('')}
  const addModel=async(e:FormEvent)=>{
    e.preventDefault()
    if(!current || !extra?.trim() || busy) return
    setBusy(true)
    try {
      const models=[...current.models.map(m=>m.id+'='+m.context),extra.trim()].join(',')
      parseModels(models)
      const {id,name,baseURL,accent}=current
      await change('save',{id,name,baseURL,accent,editing:true,models})
      refresh(id)
      setStatus('Model list saved. Clear Models in Edit provider to resume discovery.')
    } catch(e){setStatus(clean(e))}
    finally{setBusy(false)}
  }
  const refresh=(id:string)=>{
    choose(id);setEditing(null);setTick(t=>t+1);q.reload();updated()
  }
  const action=async(operation:string)=>{
    if(!current || busy) return
    setBusy(true)
    try {
      await change(operation,{id:current.id,enabled:!current.enabled})
      refresh(operation==='remove'?'codeva':current.id)
      if(operation==='refresh')setStatus('Model list reached successfully.')
    } catch(e){setStatus(clean(e))}
    finally{setBusy(false)}
  }
  const hidden=new Set(prefs['hidden-models'] as string[])
  const order=prefs['model-order'] as string[]
  const ranks=new Map(order.map((slug,i)=>[slug,i]))
  const visible=current?.enabled ? current.models.map(m=>({slug:modelSlug(current.id,m.id),displayName:m.id}))
    .filter(m=>!hidden.has(m.slug))
    .sort((a,b)=>(ranks.get(a.slug)??order.length)-(ranks.get(b.slug)??order.length)) : []
  const groups=arrangeModels(visible,prefs['favorite-models'] as string[],'')
  const options=[...groups.favorites,...groups.others]
  const target=[candidate,active].find(slug=>options.some(m=>m.slug===slug)) ?? options[0]?.slug ?? ''
  const unavailable=active.startsWith('endpoint:') && !list.some(p=>p.enabled && !hidden.has(active) &&
    p.models.some(m=>modelSlug(p.id,m.id)===active))
  const saveDefault=async()=>{
    if(busy || (current && !target)) return
    setStatus('')
    setBusy(true)
    try {
      if(await settingsClient.set({'default-chat-model':target})) setCandidate('')
      else setStatus(settingsClient.lastError??'Cannot save the default model.')
    } catch(e){setStatus(clean(e))}
    finally {setBusy(false)}
  }
  return <>
    <div className="cx-endpoint-bar"><strong>Providers</strong><button className="cx-link" aria-label="New provider" onClick={()=>setEditing('new')}><Icon name="plus"/></button>
      <button className="cx-link" onClick={()=>refresh(selection)}><Icon name="refresh"/> Refresh</button></div>
    <div className="cx-endpoint-panel">
      <nav aria-label="Model providers">
        <button aria-pressed={!current} onClick={()=>choose('codeva')}><BrandMark decorative size="small"/><span>Codeva<small>Built-in gateway</small></span></button>
        {list.map(p=><button key={p.id} aria-pressed={selection===p.id} onClick={()=>choose(p.id)}><i style={{background:p.accent}}/><span>{p.name}<small>{p.enabled?p.id:'Disabled'}</small></span></button>)}
        <button onClick={()=>setEditing('new')}><Icon name="plus"/> Add provider</button>
      </nav>
      <div className="cx-endpoint-detail">
        <div className="cx-endpoint-bar"><strong>{current?.name??'Codeva'}</strong>
          {current && <button role="switch" aria-label="Enable provider" aria-checked={current.enabled} className={'cx-switch'+(current.enabled?' on':'')} disabled={busy} onClick={()=>void action('toggle')}><span className="cx-switch-thumb"/></button>}</div>
        <small className="cx-muted">{current?current.baseURL+' · '+(current.hasKey?'Key stored locally':'No API key'):'Uses your Codeva account. Manage which models appear in the composer.'}</small>
        {q.error && <p role="status">{clean(q.error)} {/sign in/i.test(q.error) && <a href="#/login">Sign in to Codic</a>}</p>}
        <div className="cx-actions">
          {current && <>
            <button className="cx-button" onClick={()=>setEditing(current)}>Edit provider</button>
            <button className="cx-button" disabled={busy} onClick={()=>void action('refresh')}>Test connection</button>
            <button className="cx-link" onClick={()=>setRemoving(true)}>Remove</button>
          </>}
          {!current && !q.loading && !q.error && <button className="cx-link" disabled={busy || !active}
            onClick={()=>void saveDefault()}>{!active?'Default for new chats':'Make default'}</button>}
        </div>
        {current?.enabled && (target ? <div className="cx-model-add">
          <label>New chats <select className="cx-select" aria-label="Default model for new chats" value={target}
            disabled={busy || q.loading} onChange={e=>setCandidate(e.target.value)}>
            {options.map(m=><option key={m.slug} value={m.slug}>{m.displayName}</option>)}
          </select></label>
          <button className="cx-link" disabled={busy || q.loading || active===target} onClick={()=>void saveDefault()}>
            {active===target?'Default for new chats':'Make default'}
          </button>
        </div> : <p className="cx-muted">Show a model below to choose a default for new chats.</p>)}
        {unavailable && !q.loading && !q.error && <p role="status">Your saved default is unavailable. Enable it or choose another default.</p>}
        {removing && current && <div className="cx-actions">Remove {current.name} and its key?
          <button className="cx-button danger" disabled={busy} onClick={()=>void action('remove')}>Remove provider</button>
          <button className="cx-link" onClick={()=>setRemoving(false)}>Cancel</button></div>}
        {status && <p role="status">{status}</p>}
        <div className="cx-model-add"><h4>Models</h4>
          {current && extra===null && <button className="cx-link" onClick={()=>setExtra('')}>+ Add custom model</button>}
        </div>
        {current && extra!==null && <form className="cx-model-add" onSubmit={addModel}>
          <input className="cx-input" aria-label="Model ID" placeholder="model-id or model-id=128000" required autoFocus value={extra} onChange={e=>setExtra(e.target.value)}/>
          <button className="cx-button" disabled={busy}>Add model</button>
          <button className="cx-link" type="button" onClick={()=>setExtra(null)}>Cancel</button>
          {current.discover && <small className="cx-muted">Adding a model will keep the current list and switch to manual model management.</small>}
        </form>}
        <div key={(current?.id??'codeva')+tick}>{models(current?.id??'codeva')}</div>
      </div>
    </div>
    {editing && <Setup initial={editing==='new'?undefined:editing} existing={['codeva',...list.map(p=>p.id)]} onClose={()=>setEditing(null)} onSaved={refresh}/>}
  </>
}
