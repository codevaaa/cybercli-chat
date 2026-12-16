import {useEffect,useRef,useState} from 'react'
import {Link,useLocation} from 'react-router-dom'
import {ArrowUpRight,Search,X,Menu} from 'lucide-react'
import {useAuthStore} from '@stores/authStore.js'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
import {directory} from './siteLinks'
import './site.css'

export default function Navbar(){
  const {pathname}=useLocation()
  const {user}=useAuthStore()
  const codic=pathname==='/codic'
  const suffix=codic?'?next=%2Fcodic%2Faccount':''
  const account=user?'/profile':'/auth/login'+suffix
  const start=user?(codic?'/codic/account':'/chat'):'/auth/signup'+suffix
  const [mobile,setMobile]=useState(false)
  const [query,search]=useState('')
  const header=useRef(null),dialog=useRef(null)
  const close=()=>{setMobile(false);dialog.current?.close()}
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
        {[['Product','/features'],['Codic','/codic'],['Developers','/developers'],['Docs','/docs'],['Pricing','/pricing'],['Workspace','/workspace']].map(([title,url])=>
          <Link key={url} to={url} aria-current={pathname===url||pathname.startsWith(url+'/')?'page':undefined} onClick={close}>{title}</Link>)}
        <Link className="cv-mobile-account" to={account} onClick={close}>{user?'Profile':'Sign in'}</Link>
      </nav>
      <button className="cv-find" title="Search pages (Ctrl + K)" aria-label="Search pages" onClick={find}><Search size={18}/></button>
      <Link className="cv-login" to={account}>{user?'Profile':'Sign in'}</Link>
      <Link className="cv-pill" to={start}>{user?(codic?'Codic account':'Open chat'):'Get started'}<ArrowUpRight size={15}/></Link>
      <button className="cv-burger" aria-expanded={mobile} aria-label="Navigation" onClick={()=>{setMobile(!mobile)}}>{mobile?<X/>:<Menu/>}</button>
    </div>
    <dialog ref={dialog} className="cv-search" aria-label="Find a page" onClick={e=>{if(e.target===dialog.current)close()}}>
      <div><label><Search size={20}/><input aria-label="Search the site" placeholder="Search pages and tools" value={query} onChange={e=>search(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')dialog.current.querySelector('a')?.click()}}/><button aria-label="Close search" onClick={close}><X size={20}/></button></label>
      {results.map(([url,label])=><Link key={url} to={url} onClick={close}>{label}<small>{url}</small></Link>)}
      {!results.length&&<p>No pages found. Try “Codic” or “API”.</p>}</div>
    </dialog>
  </header>
}
