import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Copy, Play, Square, Terminal } from 'lucide-react'
import { CodevaWordmark } from '../../components/ui/CodevaLogo'
import { useAuthStore } from '@stores/authStore'
import api from '../../lib/api'
import './directory.css'
import './playground.css'

export default function PlaygroundPage() {
  const owner=useAuthStore(s=>s.user?.id)
  const [model,setModel]=useState('auto')
  const [temperature,setTemperature]=useState(0.4)
  const [prompt,setPrompt]=useState('')
  const [system,setSystem]=useState('')
  const [result,setResult]=useState(null)
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [raw,setRaw]=useState(false)
  const [copy,setCopy]=useState('')
  const current=useRef(null)
  useEffect(()=>()=>current.current?.abort(),[])
  const models=useQuery({
    queryKey:['playgroundModels',owner],
    queryFn:async ({signal})=>{
      const {data}=await api.get('/agent/models',{signal})
      if(!Array.isArray(data?.models) || !data.models.some(m=>m.id==='auto')) throw new Error('Model list unavailable')
      return data.models
    },
    retry:1
  })
  const options=models.data || [{id:'auto',name:'Auto'}]
  const selected=options.find(item=>item.id===model && !item.locked) || options[0]
  async function run(event) {
    event.preventDefault()
    if(!prompt.trim() || current.current) return
    const controller=new AbortController()
    current.current=controller
    const start=performance.now()
    setLoading(true)
    setResult(null)
    setError('')
    setCopy('')
    try {
      const {data}=await api.post('/agent/complete',{
        model:selected.id,temperature,system:system.trim() || undefined,
        messages:[{role:'user',content:prompt.trim()}],stream:false
      },{signal:controller.signal})
      if(controller.signal.aborted) return
      const text=data?.choices?.[0]?.message?.content
      if(typeof text!=='string'||!text.trim()) throw new Error()
      setResult({text,data,ms:Math.round(performance.now()-start)})
    } catch(reason) {
      setError(controller.signal.aborted?'Stopped waiting for the response.':
        reason.response?.status===429?'Request limit reached. Try again later.':
        'No response received. Check your connection or try another model.')
    } finally {
      current.current=null
      setLoading(false)
    }
  }
  const output=raw?JSON.stringify(result?.data,null,2):result?.text
  async function copyOutput(){
    try { await navigator.clipboard.writeText(output); setCopy('Copied') }
    catch { setCopy('Select the text to copy it manually.') }
  }
  return <main className="cv-directory cv-play">
    <header><Link to="/chat"><CodevaWordmark size={31}/></Link><Link to="/chat"><ArrowLeft size={15}/>Back to chat</Link></header>
    <section>
      <small>Workspace / Developer tools</small>
      <h1>API playground</h1>
      <p>Test a prompt, then inspect the model response and reported usage.</p>
      <div className="cv-play-grid">
        <form onSubmit={run}>
          <label>Model<select value={selected.id} onChange={e=>setModel(e.target.value)}>
            {options.map(item=><option key={item.id} disabled={item.locked} value={item.id}>{item.name}{item.locked?' · Locked':''}</option>)}
          </select></label>
          {models.isError && <p>Only Auto is available. <button type="button" onClick={()=>models.refetch()}>Retry model list</button></p>}
          <label>Temperature · {temperature.toFixed(1)}
            <input type="range" min="0" max="1" step="0.1" value={temperature} onChange={e=>setTemperature(Number(e.target.value))}/>
          </label>
          <label>System prompt<textarea rows={3} value={system} onChange={e=>setSystem(e.target.value)} placeholder="Optional instructions for this request"/></label>
          <label>User prompt<textarea required rows={6} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="What would you like to test?"/></label>
          <div className="cv-play-row">
            <Link to="/settings/api-keys">Manage API keys</Link>
            {loading ? <button type="button" key="stop" onClick={event=>{event.preventDefault();current.current?.abort()}}><Square size={15}/>Stop</button> :
              <button key="run" type="submit" disabled={!prompt.trim()}><Play size={15}/>Run prompt</button>}
          </div>
        </form>
        <article aria-label="Response">
          <div className="cv-play-row">
            <h2><Terminal size={17}/>Response</h2>
            <button disabled={!result} aria-pressed={raw} onClick={()=>{setRaw(!raw);setCopy('')}}>{raw?'Show text':'Show JSON'}</button>
          </div>
          {result ? <>
            <pre>{output}</pre>
            <div className="cv-play-row">
              <small>{result.data.model} · {result.ms} ms{result.data.usage?.total_tokens>0 && ' · '+result.data.usage.total_tokens+' tokens'}</small>
              <button onClick={copyOutput}><Copy size={15}/>Copy</button>
            </div>
            <small role="status">{copy}</small>
          </> : error ? <p role="alert">{error}</p> :
            <div className="cv-play-idle" role="status">
              <div aria-hidden="true" className={loading?'running':''}><i/><i/><i/></div>
              {loading?'Waiting for a reply…':'Run a prompt to see the response here.'}
            </div>}
        </article>
      </div>
    </section>
  </main>
}
