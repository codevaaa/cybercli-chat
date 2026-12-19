import { useState } from 'react'
import { Apple, ArrowUpRight, Download, MonitorDown, Terminal } from 'lucide-react'
import './preview.css'

const version = '0.2.9'
const releases = 'https://github.com/codevaaa/cybercli-chat/releases/'
const tag = 'codic-preview-' + version
const base = releases + 'download/' + tag + '/'
const systems = {
  windows: { title:'Windows', icon:MonitorDown, files:[['Windows x64', 'EXE', 'Codic-Setup-0.2.9.exe', 130485070]] },
  mac: { title:'macOS', icon:Apple, files:[
    ['Apple silicon', 'DMG', 'Codic-0.2.9-arm64.dmg', 131272130],
    ['Intel Mac', 'DMG', 'Codic-0.2.9-x64.dmg', 135294456],
  ] },
  linux: { title:'Linux', icon:Terminal, files:[
    ['Linux x64', 'AppImage', 'Codic-0.2.9.AppImage', 136765261],
    ['Debian / Ubuntu x64', 'DEB', 'codic-desktop_0.2.9_amd64.deb', 107949780],
  ] },
}

function device() {
  const os = typeof navigator !== 'undefined' ? navigator.userAgentData?.platform || navigator.platform || '' : ''
  if (/Win/i.test(os)) return 'windows'
  if (/Mac/i.test(os)) return 'mac'
  if (/Linux/i.test(os)) return 'linux'
  return 'windows'
}

export default function PublicPreview({platform, paused = false}) {
  const [selected,select] = useState(() => Object.hasOwn(systems,platform) ? platform : device())
  const current = systems[selected]
  return <section className="cp-release" id="codic-preview" aria-labelledby="cp-release-title">
    <header>
      <span>Public preview · {version}</span>
      <h2 id="cp-release-title">Download Codic</h2>
      <p>For trying Codic in a test workspace. These installers are unsigned. Mac images are also unnotarized. If your system blocks installation, keep its protections enabled and wait for a signed build.</p>
      <div className="cp-notes">
        <a href={releases + 'tag/' + tag}>Release notes <ArrowUpRight size={14}/></a>
        <a href={base + 'SHA256SUMS.txt'}>SHA-256 checksums <Download size={14}/></a>
      </div>
    </header>
    <div className="cp-options">
      <div role="group" aria-label="Codic operating system">
        {Object.entries(systems).map(([id,{title,icon:Icon}])=>
          <button key={id} type="button" aria-pressed={selected===id} onClick={()=>select(id)}>
            <Icon size={17} aria-hidden="true"/>{title}
          </button>)}
      </div>
      <div aria-live="polite">
        {selected==='windows' && paused ? <p>Windows downloads are paused.</p> : current.files.map(([label,format,name,bytes])=>
          <a key={name} className="cp-installer" href={base + name} aria-label={'Download Codic preview for ' + label + ' (' + format + ')'}>
            <span><strong>{label}</strong><small>{format} · {(bytes/1048576).toFixed(1)} MiB</small></span>
            <Download size={18} aria-hidden="true"/>
          </a>)}
      </div>
      <small>{selected==='mac' ? 'Check Apple menu → About This Mac for your processor.' : selected==='linux' ? 'AppImage requires FUSE 2. Choose DEB for Debian-based distributions.' : 'Requires a 64-bit Windows PC.'} This preview updates manually.</small>
    </div>
  </section>
}
