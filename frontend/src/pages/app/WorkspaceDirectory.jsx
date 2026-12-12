import {useState} from 'react'
import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {ArrowLeft,ArrowUpRight,Pin,Search} from 'lucide-react'
import api from '../../lib/api'
import {useAuthStore} from '../../stores/authStore'
import {CodevaWordmark} from '../../components/ui/CodevaLogo'
import './directory.css'

export default function WorkspaceDirectory({kind}){
  const {user}=useAuthStore()
  const agent=kind==='agents'
  const [filter,setFilter]=useState('')
  const [group,select]=useState('')
  const {data=[],isLoading,isError,refetch}=useQuery({
    queryKey:['workspaceDirectory',kind,user?.id],
    queryFn:async({signal})=>{
      const {data}=await api.get(agent?'/agents':'/chat',{signal})
      const rows=agent?data?.personas:data?.threads
      if(!Array.isArray(rows))throw new Error('Unexpected workspace response')
      return rows.filter(r=>agent?r?.id:r?._id)
    }
  })
  const groups=agent?[...new Set(data.map(item=>item.division).filter(Boolean))].sort():['Pinned','In projects']
  const results=data.filter(item=>{
    if(group && !(agent?item.division===group:group==='Pinned'?item.is_pinned:item.project_id))return false
    return [item.title,item.name,item.description,item.model_id,...(item.tags||[])].join(' ').toLowerCase().includes(filter.trim().toLowerCase())
  })
  const title=agent?'Expert agents':'Chat library'
  return <div className="cv-directory">
    <header><Link to="/chat"><CodevaWordmark size={31}/></Link><Link to="/chat"><ArrowLeft size={15}/> Back to chat</Link></header>
    <section><small>Workspace / {agent?'Agents':'Library'}</small>
      <h1>{title}</h1>
      <p>{agent?'Choose a specialist for your next conversation.':'Find an earlier conversation by title, tag or model.'}</p>
      <div className="cv-tools">
        <label><Search size={18}/><input type="search" aria-label={'Search '+kind} placeholder={agent?'Search by name or expertise':'Search conversations'} value={filter} onChange={e=>setFilter(e.target.value)}/></label>
        <select aria-label={agent?'Division':'Filter conversations'} value={group} onChange={e=>select(e.target.value)}>
          <option value="">All {agent?'divisions':'chats'}</option>
          {groups.map(g=><option key={g}>{g}</option>)}
        </select>
      </div>
      {isLoading?<p role="status">Loading {kind}…</p>:isError?<p role="alert">Could not load {kind}. <button onClick={()=>refetch()}>Try again</button></p>:
        results.length?<div className={agent?'cv-experts':'cv-history'}>{results.map(item=>agent?
          <Link to="/chat" state={{expertId:item.id}} key={item.id}><small>{item.emoji} {item.division}</small>
            <h2>{item.name}</h2><p>{item.description}</p><span>Start chat <ArrowUpRight size={16}/></span></Link>:
          <Link to={'/chat/'+encodeURIComponent(item._id)} key={item._id}>
            <div><h2>{item.is_pinned&&<Pin size={16}/>} {item.title||'Untitled chat'}</h2>
            <small>{item.model_id||'Auto'} · {item.message_count??0} messages {item.last_message_at&&' · '+new Date(item.last_message_at).toLocaleDateString()}</small></div>
            <ArrowUpRight size={20}/></Link>
        )}</div>:filter||group?<p>No matches. <button onClick={()=>{setFilter('');select('')}}>Clear filters</button></p>:<p>{agent?'No agents are available.':'Your library is empty.'} <Link to="/chat">Start a chat</Link></p>}
    </section>
  </div>
}
