import { API_BASE } from '@lib/api'
import { useState } from 'react'
import { Apple, Download, MonitorDown, Terminal, Globe2, MonitorCheck, Laptop } from 'lucide-react'
import './preview.css'
import preview from './preview.json'

const { version, files } = preview
const base = API_BASE.replace(/\/+$/, '') + '/downloads/preview/codic/' + version + '/'
const systems = {
  windows: { title:'Windows', icon:MonitorDown, files:[['Windows x64', 'EXE', files['windows-x64-exe']]] },
  mac: { title:'macOS', icon:Apple, files:[
    ['Apple silicon', 'DMG', files['macos-arm64-dmg']],
    ['Intel Mac', 'DMG', files['macos-x64-dmg']],
  ] },
  linux: { title:'Linux', icon:Terminal, files:[
    ['Linux x64', 'AppImage', files['linux-x64-AppImage']],
    ['Debian / Ubuntu x64', 'DEB', files['linux-x64-deb']],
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
      <details className="cp-digests">
        <summary>What’s new in {version}</summary>
        <p>Compare visible text from up to four tabs in Browser Guide. Review the excerpts before you send them and check quoted sources alongside the answer.</p>
        <p>In Settings → Plugins, connect an HTTPS MCP server, inspect its tools and approve each request. External tools can change data.</p>
        <p>Find related project files, combine read-only reviews and draft a follow-up after an interruption. Optional local diagnostics track memory and graphics process exits.</p>
      </details>
    </header>
    <div className="cp-options">
      <div role="group" aria-label="Codic operating system">
        {Object.entries(systems).map(([id,{title,icon:Icon}])=>
          <button key={id} type="button" aria-pressed={selected===id} onClick={()=>select(id)}>
            <Icon size={17} aria-hidden="true"/>{title}
          </button>)}
      </div>
      <div aria-live="polite">
        {selected==='windows' && paused ? <p>Windows downloads are paused.</p> : current.files.map(([label,format,{name,size:bytes}])=>
          <a key={name} className="cp-installer" href={base + name} aria-label={'Download Codic preview for ' + label + ' (' + format + ')'}>
            <span><strong>{label}</strong><small>{format} · {(bytes/1048576).toFixed(1)} MiB</small></span>
            <Download size={18} aria-hidden="true"/>
          </a>)}
      </div>
      {!(selected==='windows' && paused) && <details key={selected} className="cp-digests">
        <summary>Verify your download</summary>
        <p>Compare the SHA-256 of the file with the value below. If they differ, discard the download.</p>
        {current.files.map(([label,format,file])=><div key={file.name}>
          <strong>{label} · {format}</strong>
          <code>{file.sha256}</code>
        </div>)}
      </details>}
      <small>{selected==='mac' ? 'Check Apple menu → About This Mac for your processor.' : selected==='linux' ? 'AppImage requires FUSE 2. Choose DEB for Debian-based distributions.' : 'Requires a 64-bit Windows PC.'} This preview updates manually.</small>
      {version.startsWith('0.0.') && <small>Using a 0.2.x test build? Back up your workspace first. The version sequence restarted at 0.0.1, so you’ll need the manual installer.</small>}
    </div>
    <div className="cp-connect">
      <h3>Sign in after installation</h3>
      <ol>
        <li><Laptop aria-hidden="true"/><strong>Start in Codic</strong>Choose Continue with Codeva or Create account. Leave the app open.</li>
        <li><Globe2 aria-hidden="true"/><strong>Use email or Google</strong>Finish in the browser tab Codic opened. If you get a verification email, open it on this computer.</li>
        <li><MonitorCheck aria-hidden="true"/><strong>Check for confirmation</strong>Wait for “Codic is connected”. If prompted, match all eight characters on both screens before selecting Connect this computer.</li>
      </ol>
    </div>
  </section>
}
