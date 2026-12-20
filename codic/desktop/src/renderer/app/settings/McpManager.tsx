import { useEffect, useState } from 'react'
import type { McpCommand, McpResult } from '../../../shared/mcp'
import './mcp.css'

export function McpManager() {
  const [data,setData]=useState<McpResult>({servers:[]})
  const [active,setActive]=useState('')
  const [name,setName]=useState('')
  const [args,setArgs]=useState('{}')
  const [busy,setBusy]=useState('')
  const [error,setError]=useState('')
  const tool=data.tools?.find(item=>item.name===name)
  const run=async(command:McpCommand)=>{
    setError('')
    setBusy(command.type==='list' ? 'list' : command.id)
    try {
      const next=await window.codic.window.mcp(command)
      if (command.type==='call') setData(old=>({...next,tools:old.tools}))
      else {
        setData(next)
        setActive(command.type==='tools'?command.id:'')
        setName(next.tools?.[0]?.name??'')
        setArgs('{}')
      }
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method .*?: Error: /,'') : 'MCP request failed.')
      return false
    } finally { setBusy('') }
  }
  useEffect(()=>{ void run({type:'list'}) },[])
  return <section className="cx-mcp" aria-label="Connected tools">
    <div><strong>Connected tools</strong>
      <p className="cx-muted">Add a trusted Streamable HTTP server. Credentials stay encrypted on this device. Each discovery and tool run needs your approval.</p>
    </div>
    <form onSubmit={async event=>{
      event.preventDefault()
      const form=event.currentTarget
      const fields=new FormData(form)
      const command={type:'add' as const,id:String(fields.get('id')),url:String(fields.get('url')),token:String(fields.get('token'))}
      form.querySelector<HTMLInputElement>('[name=token]')!.value=''
      if (await run(command)) form.reset()
    }}>
      <label>Server ID<input name="id" className="cx-input" required pattern="[a-zA-Z0-9_\-]+" maxLength={48} placeholder="issues"/></label>
      <label>HTTPS endpoint<input name="url" type="url" className="cx-input" required maxLength={500} placeholder="https://example.com/mcp"/></label>
      <label>Bearer token · optional<input type="password" autoComplete="off" className="cx-input" name="token" maxLength={4096}/></label>
      <button className="cx-button primary" disabled={!!busy}>Add disabled server</button>
    </form>
    {error && <p role="alert" className="cx-error">{error}</p>}
    {data.servers.map(server=><article key={server.id}>
      <strong>{server.id}</strong> · {server.authenticated?'Bearer token':'Public'} · {server.enabled?'Enabled':'Disabled'}
      <p className="cx-muted">{server.url}</p>
      <div className="cx-actions">
        <button className="cx-button" disabled={!!busy} onClick={()=>void run({type:'toggle',id:server.id,enabled:!server.enabled})}>{server.enabled?'Disable':'Enable'}</button>
        <button className="cx-button" disabled={!!busy || !server.enabled} onClick={()=>void run({type:'tools',id:server.id})}>Discover tools</button>
        <button className="cx-button" disabled={!!busy} onClick={()=>{if(window.confirm('Remove '+server.id+' and its saved credentials?')) void run({type:'remove',id:server.id})}}>Remove</button>
        {busy===server.id && <button className="cx-button" onClick={()=>void window.codic.window.mcp({type:'cancel',id:server.id}).catch(()=>setError('Could not cancel this request.'))}>Stop</button>}
      </div>
      {active===server.id && (tool ? <div className="cx-mcp-run">
        <label>Tool<select className="cx-input" value={name} disabled={!!busy} onChange={e=>{setName(e.target.value);setArgs('{}');setData({...data,output:undefined})}}>
          {data.tools?.map(entry=><option key={entry.name} value={entry.name}>{entry.name}</option>)}
        </select></label>
        <p>{tool.description}</p>
        <details><summary>Input schema</summary><pre>{tool.schema}</pre></details>
        <label>Arguments · JSON object<textarea rows={4} className="cx-input" maxLength={2000} spellCheck={false} disabled={!!busy} value={args} onChange={e=>{setArgs(e.target.value);setData({...data,output:undefined})}}/></label>
        <button className="cx-button primary" disabled={!!busy} onClick={()=>void run({type:'call',id:server.id,tool:name,args})}>Review and run</button>
        {data.output!==undefined && <div role="status"><strong>{data.failed?'Tool reported an error':'Tool result'}</strong><pre>{data.output}</pre></div>}
      </div> : <p>No supported tools returned.</p>)}
    </article>)}
  </section>
}
