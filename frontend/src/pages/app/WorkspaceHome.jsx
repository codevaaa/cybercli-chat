import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {ArrowUpRight,LogOut,Plus,Search,FolderOpen,AudioLines,UserRound,Monitor,MessageSquare} from 'lucide-react'
import {useAuthStore} from '@stores/authStore.js'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
import {useState} from 'react'
import api from '@lib/api'
import './directory.css'
import './workspaceHome.css'

const sections=[
 ['Create',FolderOpen,[['Projects','/projects'],['Library','/library'],['Workflows','/workflows'],['Discover prompts','/discover']]],
 ['Tools',AudioLines,[['Council Mode','/chat?mode=council'],['Voice chat','/voice-chat'],['Agents','/agents'],['Playground','/playground']]],
 ['Account',UserRound,[['Usage','/usage'],['Organizations','/app/org'],['Profile','/profile'],['Settings','/settings']]],
 ['Desktop & API',Monitor,[['Codic account','/codic/account'],['Get Codic','/codic'],['API keys','/api-keys'],['Documentation','/docs']]]
]
export default function WorkspaceHome(){
  const {user,signOut}=useAuthStore()
  const [search,setSearch]=useState('')
  const query=search.trim().toLowerCase()
  const results=sections.map(([title,Icon,links])=>[title,Icon,links.filter(([name])=>(title+' '+name).toLowerCase().includes(query))]).filter(([, ,links])=>links.length)
  const chats=useQuery({
    queryKey:['recentThreads',user.id],
    queryFn:async({signal})=>{
      const {data}=await api.get('/chat',{signal})
      if(!Array.isArray(data?.threads)) throw Error('Invalid history')
      return data.threads.slice(0,4)
    }, retry:1, gcTime:0
  })
  return <main className="cv-directory workspace-home">
    <header><Link to="/"><CodevaWordmark size={32}/></Link><button onClick={()=>void signOut()}><LogOut size={16}/> Sign out</button></header>
    <section>
      <small>Codeva / Workspace</small>
      <div className="workspace-title"><h1>Your workspace</h1><Link to="/chat"><Plus size={16}/> New chat</Link></div>
      <h2><MessageSquare size={17}/> Conversations</h2>
      {chats.isPending?<p role="status">Loading conversations…</p>:chats.isError?
        <p role="alert">Couldn’t load conversations. <button onClick={()=>chats.refetch()}>Retry</button></p>:
        chats.data.length?<div className="workspace-history">{chats.data.map(t=>
        <Link key={t._id} to={'/chat/'+encodeURIComponent(t._id)}>{t.title||'Untitled conversation'}<ArrowUpRight size={16}/></Link>)}</div>:
        <p>Your conversations will appear here when you start chatting.</p>}
      <div className="workspace-browse">
        <h2>Browse workspace</h2>
        <label><Search size={16}/><input type="search" aria-label="Find a workspace tool" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find a tool or setting"/></label>
      </div>
      {!results.length && <p role="status">No matching tools. <button onClick={()=>setSearch('')}>Show all</button></p>}
      <div className="workspace-sections">{results.map(([title,Icon,links])=><div key={title}>
        <h3><Icon size={18} aria-hidden/>{title}</h3>{links.map(([name,href])=><Link key={href} to={href}>{name}<ArrowUpRight size={16}/></Link>)}
      </div>)}</div>
    </section>
  </main>
}
