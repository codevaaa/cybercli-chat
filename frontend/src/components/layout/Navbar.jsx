import {useEffect,useRef,useState} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {ArrowUpRight,ChevronDown,Search,X,Menu} from 'lucide-react'
import {useAuthStore} from '@stores/authStore.js'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
import {groups,directory} from './siteLinks'
import './site.css'

export default function Navbar(){
  const {pathname}=useLocation()
  const {user,signOut}=useAuthStore()
  const [menu,setMenu]=useState('')
  const [mobile,setMobile]=useState(false)
  const [query,search]=useState('')
  const header=useRef(null),dialog=useRef(null)
  const close=()=>{setMenu('');setMobile(false);dialog.current?.close()}
  const find=()=>{close();search('');dialog.current.showModal();dialog.current.querySelector('input').focus()}
  useEffect(close,[pathname])
  useEffect(()=>{
    function outside(e){if(!header.current?.contains(e.target)) close()}
    function key(e){
      if(e.key==='Escape') close()
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();find()}
    }
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',key)
    return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',key)}
  },[])
  const results=directory.filter(([href,label])=>(label+' '+href).toLowerCase().includes(query.trim().toLowerCase()))
  return <header ref={header} className="cv-nav">
    <a className="cv-skip" href="#site-content">Skip to content</a>
    <div className="cv-wrap cv-bar">
      <Link to="/" onClick={close} aria-label="Codeva home"><CodevaWordmark size={34}/></Link>
      <nav aria-label="Main" data-open={mobile}>
        {Object.entries(groups).map(([title,links])=><div key={title}>
          <button aria-expanded={menu===title} onClick={()=>setMenu(menu===title?'':title)}>{title}<ChevronDown size={13}/></button>
          {menu===title&&<div className="cv-dropdown">{links.map(([label,url])=><Link key={url} onClick={close} to={url}>{label}<ArrowUpRight size={14}/></Link>)}
            {title==='Workspace'&&user&&<button onClick={()=>{close();void signOut()}}>Sign out</button>}</div>}
        </div>)}
        <Link to="/pricing" onClick={close}>Pricing</Link>
        <Link className="cv-mobile-account" to={user?'/profile':'/auth/login'} onClick={close}>{user?'Profile':'Sign in'}</Link>
      </nav>
      <button className="cv-find" title="Search pages (Ctrl + K)" aria-label="Search pages" onClick={find}><Search size={18}/></button>
      <Link className="cv-login" to={user?'/profile':'/auth/login'}>{user?'Profile':'Sign in'}</Link>
      <Link className="cv-pill" to={user?'/chat':'/auth/signup'}>{user?'Open chat':'Get started'}<ArrowUpRight size={15}/></Link>
      <button className="cv-burger" aria-expanded={mobile} aria-label="Navigation" onClick={()=>{setMobile(!mobile);setMenu('')}}>{mobile?<X/>:<Menu/>}</button>
    </div>
    <dialog ref={dialog} className="cv-search" aria-label="Find a page" onClick={e=>{if(e.target===dialog.current)close()}}>
      <div><label><Search size={20}/><input aria-label="Search the site" placeholder="Search pages and tools" value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')dialog.current.querySelector('a')?.click()}}/><button aria-label="Close search" onClick={close}><X size={20}/></button></label>
      {results.map(([url,label])=><Link key={url} to={url} onClick={close}>{label}<small>{url}</small></Link>)}
      {!results.length&&<p>No pages found. Try “Codic” or “API”.</p>}</div>
    </dialog>
  </header>
}
