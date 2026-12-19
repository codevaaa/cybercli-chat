import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {ArrowLeft,ArrowUp,Copy,History,KeyRound,MessageSquare,Plus,SlidersHorizontal,Square,Trash2,X} from 'lucide-react'
import {useAuthStore} from '@stores/authStore'
import api from '../../lib/api'
import './playground.css'

const modes = ['Chat','Image','Decisions']
const examples = ['Outline a changelog for a new search feature','A paper city glowing under the northern lights','Compare a staged rollout with a full release']
const decision = 'Compare the options, identify trade-offs, state uncertainty, then recommend a course of action.'

export default function PlaygroundPage(){
  const owner=useAuthStore(s=>s.user?.id)
  return <Studio key={owner} owner={owner}/>
}

function Studio({owner}){
  const [mode,setMode]=useState(0)
  const [model,setModel]=useState(()=>{
    const requested=new URLSearchParams(location.search).get('model')
    return ['codeva/madhav','codeva/ravan'].includes(requested)?requested:'auto'
  })
  const [temperature,setTemperature]=useState(.4)
  const [system,setSystem]=useState('')
  const [prompt,setPrompt]=useState(()=>new URLSearchParams(location.search).get('prompt')?.slice(0,4000)||'')
  const [history,setHistory]=useState([])
  const [result,setResult]=useState(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [raw,setRaw]=useState(false)
  const [copy,setCopy]=useState('')
  const [showHistory,setShowHistory]=useState(false)
  const [settings,setSettings]=useState(true)
  const current=useRef(null)
  const field=useRef(null)
  useEffect(()=>()=>current.current?.abort(),[])
  const models=useQuery({
    queryKey:['playgroundModels',owner],
    queryFn:async ({signal})=>{
      const {data}=await api.get('/agent/models',{signal})
      if(!Array.isArray(data?.models)||!data.models.some(m=>m.id==='auto'&&!m.locked))throw new Error()
      return data.models
    },retry:1
  })
  const options=models.data||[{id:'auto',name:'Auto'}]
  const selected=options.find(m=>m.id===model&&!m.locked)||options.find(m=>m.id==='auto')
  const image=mode===1
  function changeMode(index){
    setMode(index);setResult(null);setError('');setCopy('');setRaw(false)
  }
  function restore(row){
    changeMode(row?.mode??mode)
    setPrompt(row?.prompt||'')
    if(row){
      setResult(row);setTemperature(row.temperature);setSystem(row.system);setModel(row.model)
    }
    setShowHistory(false)
    field.current?.focus()
  }
  async function run(event){
    event.preventDefault()
    if(!prompt.trim()||current.current)return
    if(!image && selected.id!==model)return setError('Select an available model before sending.')
    const controller=new AbortController()
    current.current=controller
    const start=performance.now()
    setLoading(true);changeMode(mode)
    try{
      const {data}=await api.post(image?'/images/create':'/agent/complete',image?{prompt:prompt.trim()}:{
        model:selected.id,temperature,
        system:[mode===2?decision:'',system.trim()].filter(Boolean).join('\n')||undefined,
        messages:[{role:'user',content:prompt.trim()}],stream:false
      },{signal:controller.signal})
      if(controller.signal.aborted)return
      const text=image?data?.url:data?.choices?.[0]?.message?.content
      if(typeof text!=='string'||!text.trim()||image&&!/^(https:\/\/image\.pollinations\.ai\/|data:image\/(png|jpeg|webp);base64,)/i.test(text))throw new Error()
      const row={id:crypto.randomUUID(),mode,temperature,system,prompt,model:selected.id,text,data,ms:Math.round(performance.now()-start)}
      setResult(row)
      setHistory(list=>[row,...list].slice(0,20))
      setPrompt('')
    }catch(e){
      setError(controller.signal.aborted?'Stopped waiting for the response.':
        e.response?.status===429?'Request limit reached. Try again later.':
        e.response?.status===403?'Your plan does not include this selection. Choose a different model.':
        'No response received. Check your connection or try another model.')
    }finally{
      current.current=null
      setLoading(false)
    }
  }
  const output=raw?JSON.stringify(result?.data,null,2):result?.text
  async function copyOutput(){
    try {await navigator.clipboard.writeText(output);setCopy('Copied')}
    catch {setCopy('Select the text to copy it manually.')}
  }
  return <main className="pg-studio">
    <aside data-open={showHistory}>
      <div className="pg-row"><strong>Run history</strong><button onClick={()=>setShowHistory(false)} className="pg-mobile" aria-label="Close history"><X size={16}/></button></div>
      <button className="pg-new" disabled={loading} onClick={()=>restore()}><Plus size={16}/>New prompt</button>
      <small>Last 20 runs · This visit only</small>
      <nav>{history.map(row=><button key={row.id} disabled={loading} aria-current={result===row} onClick={()=>restore(row)}><small>{modes[row.mode]} · {row.mode===1?'Image generator':row.model}</small><span>{row.prompt}</span></button>)}</nav>
      {!!history.length&&<button disabled={loading} onClick={()=>{setHistory([]);restore()}}><Trash2 size={15}/>Clear history</button>}
      <Link to="/api-keys"><KeyRound size={15}/>API keys</Link>
      <Link to="/workspace"><ArrowLeft size={15}/>Workspace</Link>
    </aside>
    <div className="pg-body">
      <header>
        <button aria-label="Run history" className="pg-mobile" onClick={()=>setShowHistory(true)}><History size={18}/></button>
        <div className="pg-tabs">{modes.map((label,i)=><button disabled={loading} key={label} aria-pressed={mode===i} onClick={()=>changeMode(i)}>{label}</button>)}</div>
        {image?<small>Image generator</small>:<select aria-label="Model" disabled={loading} value={model} onChange={e=>{setModel(e.target.value);setError('')}}>
          {selected.id!==model&&<option disabled value={model}>{model} · {models.isPending?'Checking access':'Unavailable, choose another'}</option>}
          {options.filter(m=>m.id!==model||selected.id===model).map(m=><option key={m.id} disabled={m.locked} value={m.id}>{m.name}{m.tier?' · '+m.tier:''}{m.locked?' · Locked':''}</option>)}
        </select>}
        {!image&&<button aria-label="Parameters" aria-expanded={settings} onClick={()=>setSettings(!settings)}><SlidersHorizontal size={18}/></button>}
      </header>
      {!image&&settings&&<div className="pg-settings">
        <label>System prompt<textarea disabled={loading} value={system} rows={1} onChange={e=>setSystem(e.target.value)} placeholder="Optional instructions for this request"/></label>
        <label>Temperature · {temperature.toFixed(1)}<input disabled={loading} type="range" min="0" max="1" step="0.1" value={temperature} onChange={e=>setTemperature(+e.target.value)}/></label>
        {models.isError&&<button onClick={()=>models.refetch()}>Retry model list</button>}
      </div>}
      <article aria-label="Response">
        {result?<div className="pg-result">
          <p>{result.prompt}</p>
          <div className="pg-row"><small>{result.data.model|| (image?'Image':result.model)} · {result.ms} ms{result.data.usage?.total_tokens>0&&' · '+result.data.usage.total_tokens+' tokens'}</small>
          <button aria-pressed={raw} onClick={()=>{setRaw(!raw);setCopy('')}}>{raw?'Show text':'Show JSON'}</button></div>
          {image&&!raw?<img src={output} alt={result.prompt} referrerPolicy="no-referrer" onError={()=>setError('Image unavailable. Try a different prompt.')}/>:<pre>{output}</pre>}
          <div className="pg-row"><button onClick={()=>restore(result)}>Edit prompt</button><small role="status">{copy}</small><button onClick={copyOutput}><Copy size={15}/>{image&&!raw?'Copy image URL':'Copy'}</button></div>
        </div>:<div className="pg-idle" role="status"><MessageSquare size={26}/><h1>API playground</h1>
          {loading?'Waiting for a reply…':<><p>{[ 'Run an independent prompt and inspect the response.','Describe an image to generate using your image allowance.','Compare options and trade-offs with the selected model.'][mode]}</p>
          <button onClick={()=>{setPrompt(examples[mode]);field.current?.focus()}}>{examples[mode]} ↗</button></>}</div>}
      </article>
      {error&&<div role="alert">{error}</div>}
      <form onSubmit={run}>
        <textarea ref={field} required disabled={loading} aria-label="User prompt" placeholder={image?'Describe your image…':'Ask anything'} rows={3} value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')e.currentTarget.form.requestSubmit()}}/>
        <div className="pg-row"><small>{prompt.length} characters · Ctrl + Enter</small>{loading?<button type="button" key="stop" onClick={()=>current.current?.abort()}><Square size={14}/>Stop</button>:<button type="submit" key="run" disabled={!prompt.trim()}><ArrowUp size={15}/>Run prompt</button>}</div>
      </form>
    </div>
  </main>
}
