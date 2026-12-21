import {RemotePage,useBrowserSession} from './NaradSession'
import {useState,useEffect,useRef} from 'react'
import {ArrowLeft,ArrowRight,ArrowUpRight,Globe,Plus,RotateCw,X,Search,Maximize2,Minimize2} from 'lucide-react'
import {API_BASE,getFreshToken} from '../../lib/api.js'

export function publicUrl(raw){
  try {
    const u=new URL(raw)
    if(u.protocol!=='https:'||u.username||u.password||u.port||!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)||
      /(^|\.)(localhost|local|internal|test|invalid|arpa|onion)$/i.test(u.hostname)||u.origin===location.origin) return null
    return u.href
  } catch {return null}
}

export async function searchNarad(query,signal){
  const token=await getFreshToken()
  if(!token)throw new Error('Sign in again to search.')
  const response=await fetch(API_BASE+'/coder/web-search',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query:query.slice(0,500),maxResults:6}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
  })
  if(!response.ok)throw new Error('Search is unavailable. Please try again.')
  const data=await response.json()
  return (data.results||[]).filter(r=>publicUrl(r.url)).slice(0,6)
}

const home={value:'',name:'New tab'}
function Tab({visible,attach,initial,session,manual,tab,bridge}){
  const [history,setHistory]=useState([initial||home])
  const [index,setIndex]=useState(0)
  const page=history[index]
  const [address,setAddress]=useState(page.value)
  const [refresh,setRefresh]=useState(0)
  const [error,setError]=useState('')
  const [results,setResults]=useState([])
  const [loading,setLoading]=useState(false)
  const [date,setDate]=useState(()=>new Date())
  const addressRef=useRef(null)
  useEffect(()=>()=>{void session.run({type:'close',tab}).catch(()=>{})},[tab,session])
  useEffect(()=>{
    if(!visible)return
    const timer=setInterval(()=>setDate(new Date()),10000)
    return ()=>clearInterval(timer)
  },[visible])
  useEffect(()=>{
    setAddress(page.value);setError('');setResults([]);setLoading(false)
    if(!page.value||page.url)return
    if(page.results&&!refresh){setResults(page.results);return}
    const controller=new AbortController()
    setLoading(true)
    searchNarad(page.value,controller.signal).then(rows=>{
      if(!controller.signal.aborted)setResults(rows)
    }).catch(()=>{if(!controller.signal.aborted)setError('Search unavailable. Try again or enter an HTTPS address.')})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return ()=>controller.abort()
  },[page,refresh])
  function navigate(raw){
    let value=raw.trim()
    if(!value)return
    if(/^[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(value))value='https://'+value
    const url=publicUrl(value)
    if(!url && /^(?:[a-z][\w+.-]*:|\/\/|localhost\b|\d+\.\d+\.)/i.test(value)){
      setError('Enter a public HTTPS address.');return
    }
    setHistory([...history.slice(0,index+1),{value,url}].slice(-32))
    setIndex(Math.min(31,index+1))
  }
  return <div className="nb-page" hidden={!visible}>
    <form onSubmit={e=>{e.preventDefault();navigate(address)}}>
      <button type="button" aria-label="Back" disabled={!index&&!page.url} onClick={()=>page.url?bridge.current?.({type:'back'}):setIndex(index-1)}><ArrowLeft/></button>
      <button type="button" aria-label="Forward" disabled={index===history.length-1&&!page.url} onClick={()=>page.url?bridge.current?.({type:'forward'}):setIndex(index+1)}><ArrowRight/></button>
      <button type="button" aria-label="Reload" onClick={()=>page.url?bridge.current?.({type:'reload'}):setRefresh(refresh+1)}><RotateCw/></button>
      <input ref={addressRef} aria-label="Search or enter an address" maxLength={500} placeholder="Search or enter an HTTPS address" value={address} onChange={e=>setAddress(e.target.value)}/>
      <button aria-label="Go"><Search/></button>
    </form>
    {error&&<p role="alert">{error}</p>}
    {!page.value?<div className="nb-home">
      <div className="nb-sun"><Globe/></div>
      <time>{date.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>
      <small>{date.toLocaleDateString([],{weekday:'long',month:'long',day:'numeric'})}</small>
      <button onClick={()=>addressRef.current?.focus()}><Search/> Search the web</button>
      <p>Say “Search for…” during a call or type it in chat. Pages open in an isolated cloud browser.</p>
    </div>:page.url?<><div className="nb-notice">Isolated session · <a target="_blank" rel="noopener noreferrer" href={publicUrl(address)||page.url}>Open in a new tab <ArrowUpRight/></a></div>
      <RemotePage key={page.url} url={page.url} visible={visible} tab={tab} session={session} agent={page===initial} bridge={bridge} manual={manual} onAddress={setAddress}/></>:<div className="nb-results">
      {loading?<p role="status">Searching…</p>:!results.length&&!error?<p>No results. Try a different search.</p>:null}
      {page.results?.length>0&&<p>Say “Open result one” or “रिजल्ट एक खोलो” for your latest voice or chat search.</p>}
      {results.map((r,i)=><article key={i}><small>{i+1} · {new URL(r.url).hostname}</small>
        <button onClick={()=>navigate(r.url)}>{r.title||r.url}</button><p>{r.snippet}</p>
        <button onClick={()=>attach({name:r.title||r.url,text:(r.title+'\n'+r.url+'\n'+r.snippet).slice(0,1000)})}>Attach to chat</button>
        <a href={r.url} target="_blank" rel="noopener noreferrer">Open site <ArrowUpRight/></a></article>)}
    </div>}
  </div>
}

export default function NaradBrowser({close,attach,search,manual,takeControl,bridge,lotus}){
  const {session,connecting,error,setError,connect}=useBrowserSession(takeControl)
  const [changing,setChanging]=useState(false)
  async function toggle(){
    setChanging(true)
    try{
      const result=await session.run({type:'control',manual:!manual})
      if(result){takeControl(result.manual);setError('')}
    }catch(e){setError(e.message)}
    finally{setChanging(false)}
  }
  const [tabs,setTabs]=useState([{id:0,name:'New tab'}])
  const [active,setActive]=useState(0)
  const [full,setFull]=useState(false)
  const next=useRef(1)
  const last=useRef(null)
  function add(initial){
    const tab={id:next.current++,name:initial?.value||'New tab',initial}
    setTabs(old=>[...old.slice(-5),tab]);setActive(tab.id)
  }
  useEffect(()=>{
    if(session && search?.value && !manual && last.current!==search){
      last.current=search
      add(search)
    }
  },[search,session,manual])
  return <aside className={'nb'+(full?' nb-full':'')} aria-label="Naarad browser">
    <nav><Globe/> Naarad’s browser
      <button aria-label="New browser tab" disabled={!session||tabs.length>=6} onClick={()=>add()}><Plus/></button>
      <button aria-label={full?'Restore split view':'Expand browser'} onClick={()=>setFull(!full)}>{full?<Minimize2/>:<Maximize2/>}</button>
      <button aria-label="Close browser" onClick={close}><X/></button></nav>
    {error&&<div role="alert" className="nb-error">{error}</div>}
    {!session?<section className="nb-connect">
      <div>{connecting&&<i className="nb-dots" aria-hidden="true"/>}{lotus}</div>
      {connecting?<h3 role="status">Connecting to browser…</h3>:<>
        <h3>Browse with Naarad</h3>
        <p>Start a private Chromium session with your Codeva account. Naarad can open public sites and scroll at your request. Take over anytime.</p>
        {search?.url && publicUrl(search.url) && <p>Ready to open <a href={publicUrl(search.url)} target="_blank" rel="noopener noreferrer">{new URL(search.url).hostname} ↗</a></p>}
        {search?.results?.length>0 && <ul>{search.results.map((r,i)=>publicUrl(r.url)&&<li key={i}><a href={publicUrl(r.url)} target="_blank" rel="noopener noreferrer">{r.title}</a></li>)}</ul>}
        <button className="nr-accent" onClick={connect}>Connect browser</button>
        <small>Closes after 2 minutes idle or 10 minutes total. Cookies are discarded.</small>
      </>}
    </section>:<>
    <div className="nb-control"><span>{manual?'You control this browser':'Naarad has control'}</span>
      <button aria-pressed={manual} disabled={changing} onClick={toggle}>{manual?'Let Naarad browse':'Take over'}</button>
    </div>
    <div className="nb-tabs">{tabs.map(t=><div key={t.id} data-active={active===t.id}>
      <button aria-pressed={active===t.id} onClick={()=>setActive(t.id)}>{t.name}</button>
      <button aria-label={'Close '+t.name} onClick={()=>{
        const left=tabs.filter(x=>x!==t)
        if(!left.length)return close()
        setTabs(left)
        if(t.id===active)setActive(left.at(-1).id)
      }}><X/></button>
    </div>)}</div>
    {tabs.map(t=><Tab key={t.id} tab={t.id} bridge={bridge} manual={manual} session={session} visible={active===t.id} initial={t.initial} attach={attach}/>)}
    </>}
  </aside>
}
