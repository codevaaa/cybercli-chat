import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {ArrowUpRight,LogOut,Plus} from 'lucide-react'
import {useAuthStore} from '@stores/authStore.js'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
import api from '@lib/api'
import './directory.css'
import './workspaceHome.css'

const sections=[
 ['Create',[['Projects','/projects'],['Library','/library'],['Workflows','/workflows'],['Discover prompts','/discover']]],
 ['Tools',[['Council Mode','/chat?mode=council'],['Voice chat','/voice-chat'],['Agents','/agents'],['Playground','/playground']]],
 ['Account',[['Codic account','/codic/account'],['Usage','/usage'],['Organizations','/app/org'],['Profile','/profile'],['Settings','/settings']]]
]
export default function WorkspaceHome(){
  const {user,signOut}=useAuthStore()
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
      <h2>Conversations</h2>
      {chats.isPending?<p role="status">Loading conversations…</p>:chats.isError?
        <p role="alert">Couldn’t load conversations. <button onClick={()=>chats.refetch()}>Retry</button></p>:
        chats.data.length?<div className="workspace-history">{chats.data.map(t=>
        <Link key={t._id} to={'/chat/'+encodeURIComponent(t._id)}>{t.title||'Untitled conversation'}<ArrowUpRight size={16}/></Link>)}</div>:
        <p>Your conversations will appear here when you start chatting.</p>}
      <div className="workspace-sections">{sections.map(([title,links])=><div key={title}>
        <h2>{title}</h2>{links.map(([name,href])=><Link key={href} to={href}>{name}<ArrowUpRight size={16}/></Link>)}
      </div>)}</div>
    </section>
  </main>
}
