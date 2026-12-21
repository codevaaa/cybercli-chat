import {useEffect,useRef,useState} from 'react'
import {getFreshToken,API_BASE} from '../../lib/api.js'

async function request(path,body,signal){
  const token=await getFreshToken()
  if(!token)throw Error('Sign in to Codeva to connect your browser.')
  const timeout=AbortSignal.timeout(path==='connect'?85000:22000)
  const res=await fetch(API_BASE+'/narad/browser/'+path,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(body),keepalive:body.type==='end',
    signal:signal?AbortSignal.any([signal,timeout]):timeout,
  })
  if(res.status===410)return null
  if(res.status===401 || res.status===403)throw Error('Sign in to Codeva again to continue.')
  if(res.status===429)throw Error('Too many commands. Please wait a moment.')
  if(res.status===409)throw Error(path==='connect'?'Close your previous session or wait two minutes.':'Browser busy. Try again.')
  if(!res.ok)throw Error(path==='connect'?'Cloud browser unavailable. Try connecting again.':'Could not load this page. Try another public HTTPS site.')
  return res.status===204?true:res.json()
}

export function useBrowserSession(takeControl){
  const [session,setSession]=useState(null)
  const [connecting,setConnecting]=useState(false)
  const [error,setError]=useState('')
  const opening=useRef(null)
  const latest=useRef(takeControl)
  latest.current=takeControl
  useEffect(()=>()=>opening.current?.abort(),[])
  useEffect(()=>{
    if(!session)return
    const close=()=>session.close()
    window.addEventListener('pagehide',close)
    return ()=>{window.removeEventListener('pagehide',close);close()}
  },[session])
  async function connect(){
    if(opening.current || session)return
    const controller=opening.current=new AbortController()
    setConnecting(true);setError('')
    try{
      const {id,expires}=await request('connect',{consent:true},controller.signal)
      let closed=false
      let idle
      function close(){
        if(closed)return
        closed=true
        clearTimeout(idle)
        controller.abort()
        void request('control',{type:'end',id}).catch(()=>{})
      }
      function expire(){
        if(closed)return
        close()
        setSession(null);latest.current(false)
        setError('Session ended. Connect again for a fresh browser.')
      }
      function touch(){
        clearTimeout(idle)
        idle=setTimeout(expire,Math.min(expires-Date.now(),119000))
      }
      if(controller.signal.aborted){close();return}
      touch()
      setSession({close,async run(cmd){
        if(closed)return
        if(cmd.type!=='view')touch()
        const data=await request('control',{...cmd,id},controller.signal)
        if(!data)expire()
        if(!closed)return data
      }})
    }catch(e){
      if(!controller.signal.aborted)setError(e.message)
    }finally{
      opening.current=null
      setConnecting(false)
    }
  }
  return {session,connecting,error,setError,connect}
}

// Render only screenshots of the isolated session. No site markup, scripts or
// credentials are loaded into Codeva's DOM or automatically sent to the model.
export function RemotePage({session,tab,url,agent,visible,manual,bridge,onAddress}){
  const [frame,setFrame]=useState(null)
  const [error,setError]=useState('')
  const [pending,setPending]=useState(false)
  const busy=useRef(false)
  const current=useRef(null)
  const image=useRef(null)
  const queue=useRef(Promise.resolve())
  const text=useRef('')
  const inputTimer=useRef(null)
  const [revision,setRevision]=useState(0)
  function send(cmd,quiet=false){
    if(quiet && busy.current)return
    const token=current.current
    const next=queue.current.then(()=>token && token===current.current?perform(cmd,quiet):false)
    queue.current=next.catch(()=>false)
    return next
  }
  async function perform(cmd,quiet){
    busy.current=true
    if(!quiet)setPending(true)
    const marker=current.current
    try{
      const data=await session.run({...cmd,tab})
      if(!data || marker!==current.current)return false
      setFrame(data)
      if(cmd.type!=='view'||data.url!==frame?.url)onAddress(data.url)
      setError('')
      return true
    }catch(e){
      if(marker===current.current)setError(e.message)
      return false
    }finally{
      if(marker===current.current){busy.current=false;setPending(false)}
    }
  }
  useEffect(()=>{
    current.current={}
    setFrame(null);setError('')
    busy.current=false
    void send({type:'open',url,agent})
    return ()=>{current.current=null}
  },[url,session,tab,revision])
  useEffect(()=>{
    if(!visible)return
    const command=async cmd=>{
      if(cmd.agent && manual)return false
      return send(cmd)
    }
    bridge.current=command
    const timer=setInterval(()=>{
      if(!document.hidden && frame && !error && !busy.current)void send({type:'view'},true)
    },2500)
    return ()=>{
      if(bridge.current===command)bridge.current=null
      clearInterval(timer)
      clearTimeout(inputTimer.current)
      text.current=''
    }
  },[visible,manual,frame?.url,error,session])
  function flush(key){
    clearTimeout(inputTimer.current)
    const value=text.current
    text.current=''
    if(value)void send({type:'text',text:value,key})
    else if(key)void send({type:'key',key})
  }
  function keyboard(e){
    if(!manual||e.metaKey||e.ctrlKey||e.altKey||e.key==='Tab')return
    if(e.key.length===1){
      e.preventDefault()
      if(text.current.length<512)text.current+=e.key
      clearTimeout(inputTimer.current)
      inputTimer.current=setTimeout(()=>flush(),300)
    }else if(['Backspace','Enter','Escape','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault()
      if(e.key==='Backspace' && text.current)text.current=text.current.slice(0,-1)
      else flush(e.key)
    }
  }
  return <div className="nb-screen">
    {error&&<div role="alert">{error} <button onClick={()=>setRevision(n=>n+1)}>Retry</button></div>}
    {pending&&<span role="status">Loading page…</span>}
    {frame&&<img ref={image} draggable={false} src={'data:image/jpeg;base64,'+frame.image}
      alt={frame.title||'Cloud browser page'} tabIndex={manual?0:-1} onKeyDown={keyboard}
      onWheel={e=>{if(manual && !busy.current && e.deltaY)void send({type:'scroll',delta:Math.sign(e.deltaY)*420})}}
      onClick={e=>{
        if(!manual||busy.current)return
        image.current.focus()
        const rect=e.currentTarget.getBoundingClientRect()
        void send({type:'click',x:Math.floor((e.clientX-rect.left)*1120/rect.width),y:Math.floor((e.clientY-rect.top)*700/rect.height)})
      }}/>}
    <small>{manual?'Click the page, type or scroll. Use your own browser for passwords and payments.':'Say “Scroll down” or “Open link” followed by its name.'}</small>
  </div>
}
