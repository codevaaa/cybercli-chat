import {useEffect, useState} from 'react'
import {Link} from 'react-router-dom'
import {Apple, ArrowLeft, ArrowUpRight, Download, Monitor, RotateCw, Terminal} from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import {API_BASE} from '@lib/api'
import './platform.css'

const systems = {
  windows: {name:'Windows', icon:Monitor, requirement:'Windows 10 or later · x64', files:[
    ['EXE','Codeva-win-x64.exe','Run the installer, then open Codeva from the Start menu.']
  ]},
  mac: {name:'macOS', icon:Apple, requirement:'macOS 12 or later · Universal', files:[
    ['DMG','Codeva-mac-universal.dmg','Open the disk image, drag Codeva into Applications, then open the app.']
  ]},
  linux: {name:'Linux', icon:Terminal, requirement:'Linux · x64', files:[
    ['AppImage','Codeva-linux-x64.AppImage','In file properties, allow executing the AppImage as a program, then open it.'],
    ['Debian','Codeva-linux-x64.deb','On Debian or Ubuntu, open the .deb file in your package manager and choose Install.']
  ]},
}

function Package({file:[type,name,steps]}) {
  const url = API_BASE + '/downloads/' + name
  const [status,setStatus] = useState('checking')
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    setStatus('checking')
    // The API checks the actual release and redirects only for published files.
    fetch(url,{method:'HEAD',redirect:'manual',cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])})
      .then(response=>{
        if(controller.signal.aborted) return
        setStatus(response.type === 'opaqueredirect' ? 'ready' : response.status === 404 ? 'unpublished' : 'offline')
      }).catch(()=>{if(!controller.signal.aborted)setStatus('offline')})
    return ()=>controller.abort()
  },[url,attempt])
  return <article>
    <h2>{type}</h2>
    <p>{steps}</p>
    <div role="status">
      {status==='ready' ? <a className="cv-file" href={url}><Download size={17}/> Download {type}</a> :
       status==='checking' ? 'Checking release…' :
       <>{status==='unpublished'?'Installer not published yet.':'Could not verify this release.'}
       <button onClick={()=>retry(n=>n+1)}><RotateCw size={15}/> Check again</button></>}
    </div>
  </article>
}

export default function PlatformDownload({platform}) {
  const {name,icon:Icon,requirement,files}=systems[platform]
  return <div className="cv-platform">
    <SEOHead title={'Download Codeva for '+name} path={'/downloads/'+platform}/>
    <Link to="/downloads"><ArrowLeft size={16}/> All downloads</Link>
    <div className="cv-os-layout">
      <header>
        <div className="cv-os-art"><Icon size={48} strokeWidth={1.4}/></div>
        <h1>Codeva for <em>{name}</em></h1>
        <p>{requirement}</p>
        <nav aria-label="Choose platform">{Object.entries(systems).map(([key,os])=>
          <Link key={key} to={'/downloads/'+key} aria-current={key===platform?'page':undefined}>{os.name}</Link>)}</nav>
      </header>
      <div>{files.map(file=><Package key={file[1]} file={file}/>)}
        <article><h2>Continue in the browser</h2><p>Sign in to open your chats and projects on this device.</p>
        <Link to="/chat">Open Codeva Chat <ArrowUpRight size={17}/></Link></article>
      </div>
    </div>
    <footer>Looking for the coding workspace? <Link to={'/codic?platform='+platform+'#codic-preview'}>Download Codic preview <ArrowUpRight size={16}/></Link></footer>
  </div>
}
