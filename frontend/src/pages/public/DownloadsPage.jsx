import {useState} from 'react'
import {Atlas,Group,Paths} from './Atlas'
import EditorDownloads from './EditorDownloads'

const systems=[
 ['Windows','Check for the Windows x64 installer.','/downloads/windows'],
 ['macOS','Choose a disk image for your Mac.','/downloads/mac'],
 ['Linux','Check available Linux formats.','/downloads/linux']
]
export default function DownloadsPage(){
  const [active,set]=useState('All')
  return <Atlas category="Software / Downloads" art="computer" path="/downloads" title="Choose your workspace" summary="Start with Codic for a local repository, add CyberCoder to VS Code or bring Codeva into your browser."
    actions={[['Get Codic','/codic#codic-preview'],['Set up VS Code','/docs/vscode-extension']]}>
    <Group title="Codic · Public preview">
      <p>These are unsigned manual downloads for testing. Choose your system to see the installer and checksum.</p>
      <Paths items={systems.map(([name,,route])=>[name, name==='macOS' ? 'Apple silicon and Intel disk images' : name==='Windows' ? 'Windows x64 setup' : 'AppImage and Debian packages', '/codic?platform='+route.split('/').pop()+'#codic-preview'])}/>
    </Group>
    <Group title="Add to your tools"><Paths items={[['Browser extension','Work with selected text and pages in Chrome.','/chrome-extension'],['CyberCoder CLI','Use the terminal for coding tasks.','/product'],['VS Code','Explain a selection, refactor and generate tests.','/docs/vscode-extension']]}/></Group>
    <Group title="Codeva desktop">
      <p>These are the standalone chat app releases. For a coding workspace, choose Codic above.</p>
      <div className="at-tabs mb-6">{['All',...systems.map(row=>row[0])].map(os=><button key={os} aria-pressed={active===os} onClick={()=>set(os)}>{os}</button>)}</div>
      <Paths items={systems.filter(([name])=>active==='All'||active===name)}/>
    </Group>
    <EditorDownloads/>
    <Group title="Before opening an installer">
      <details><summary>How do I choose a build?</summary><p>Match the app name, operating system and processor architecture. If a build is unavailable, use the browser version until a compatible release is published.</p></details>
      <details><summary>What if my system shows a warning?</summary><p>Stop the installation and verify the publisher and release source. Keep your security settings enabled. Include the filename and app version when contacting support.</p></details>
    </Group>
  </Atlas>
}
