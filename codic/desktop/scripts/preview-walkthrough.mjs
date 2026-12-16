// Run after the packaged Playwright walkthrough. Only include known fixture captures.
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const {version} = JSON.parse(await readFile(path.join(root,'package.json'), 'utf8'))
const release = path.join(root, 'release')
const target = path.join(release, 'preview')
const checksum = (await readFile(path.join(release, `Codic Setup ${version}.exe.sha256`),'utf8')).slice(0,64)
const groups = [
  // Only captured screens from the isolated local fixture belong in this list.
  ['Providers and navigation', ['add-provider','provider-identity','provider-config','provider-validation','provider-favorites','custom-provider','endpoint-chat','skill-picker','chat-actions','editor-picker','timeline']],
  ['Workspace', ['new-thread','browser','browser-profiles','browser-split','browser-draft','browser-comment','attach-menu','folder-selection','scratch-context','edit-approval','review-complete','profile-menu','usage-signed-in','providers-signed-in']],
  ['Settings', ['settings-general-settings','settings-project','settings-appearance','settings-keyboard-shortcuts','settings-snapshots','settings-integrations','settings-plugins-settings','settings-skills-settings','settings-scheduled-tasks','settings-git-settings','settings-storage','settings-connections','settings-archived-chats']],
  ['Companions and agents', ['pets-gallery','pet-create','mini','mini-draft','profile-edit','swarm','browser-guide']],
  ['Navigation', ['first-run','login','select-workspace','command-palette','projects','skills','automations','plugins','pull-requests','archive']],
  ['More settings', ['settings-notifications','settings-personalization','settings-agent','settings-mcp-settings','settings-hooks-settings','settings-worktrees','settings-environments','settings-account','settings-debug','settings-about']]
]
const labels = {
  'new-thread':'New chat', browser:'Browser and tools', 'browser-draft':'Browser capture', 'browser-comment':'Pin a comment',
  'scratch-context':'Draft with project files', 'review-complete':'Approved edit', 'profile-menu':'Account menu',
  'usage-signed-in':'Usage by provider', 'providers-signed-in':'Providers and models', 'settings-git-settings':'Source control', 'settings-mcp-settings':'MCP servers'
}
await mkdir(target, {recursive:true})
// The website and MV3 suites are optional. Only display their named fixture images.
for (const [title,dir,names] of [
  ['Website',path.join(target,'web'),['launch-1360','launch-390','Providers','Skills','direct-usage','account','profile','mobile']],
  ['Chrome extension',path.join(root,'../../chrome-extension/dist/screenshots'),['assistant-sources','assistant-citations','assistant-tabs','writing-revision','writing-insights','fields-review','fields-rewrite','settings-dark']],
]) {
  const available=names.filter(name=>existsSync(path.join(dir,name+'.png')))
  if(!available.length) continue
  for(const name of available) {
    const id=title.split(' ')[0].toLowerCase()+'-'+name
    await copyFile(path.join(dir,name+'.png'),path.join(target,id+'.png'))
    labels[id]=name.replaceAll('-',' ').replace(/^./,c=>c.toUpperCase())
  }
  groups.push([title,available.map(name=>title.split(' ')[0].toLowerCase()+'-'+name)])
}
await copyFile(path.join(root,'assets/brand/codic-logo.svg'),path.join(target,'codic.svg'))
const sections = []
for (const [title, names] of groups) {
  const cards = []
  for (const name of names) {
    const label = labels[name] ?? name.replace(/^settings-|\-settings$/g,'').replaceAll('-',' ').replace(/^./, c=>c.toUpperCase())
    if(!/^(website|chrome)-/.test(name)) await copyFile(path.join(root,'test-results/walkthrough',name+'.png'), path.join(target,name+'.png'))
    cards.push(`<a href="${name}.png"><img src="${name}.png" width="1360" height="860" alt=""><span>${label}</span></a>`)
  }
  sections.push(`<section id="s${sections.length}"><h2>${title}</h2><div>${cards.join('')}</div></section>`)
}
await writeFile(path.join(target,'index.html'), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Codic ${version} · Windows walkthrough</title>
<style>
*{box-sizing:border-box}body{color:#f6f6f6;background:#141414;font:15px/1.55 system-ui;margin:0 auto;max-width:1450px;padding:4vw}
header,nav,footer{display:flex;gap:20px;align-items:center;flex-wrap:wrap}header img{width:46px}h1,h2{font-weight:550;margin:0}
h2{margin-bottom:14px;font-size:20px}p,code{color:#bdbdbd}code{overflow-wrap:anywhere}nav{margin-top:26px}
nav a{color:#ccacff;text-decoration:none}section{padding-top:40px}section div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr));gap:20px}
section a{border:1px solid #424242;border-radius:14px;background:#212121;overflow:hidden;text-decoration:none;color:inherit}
a:hover,a:focus-visible{border-color:#b58af8;color:white}a img{width:100%;height:auto;aspect-ratio:1360/860;object-fit:contain;display:block;background:#161616}a span{display:block;padding:12px 16px}
dialog{background:#212121;color:white;border:1px solid #444;border-radius:16px;max-width:97vw;padding:10px}
dialog::backdrop{background:#000c}dialog img{display:block;max-width:92vw;max-height:76vh;margin:auto}footer{padding:12px 4px 2px;gap:8px}strong{margin-right:auto}
button{font:inherit;background:#373737;color:white;border:0;padding:6px 14px;border-radius:8px;cursor:pointer}button:hover{background:#673ab7}
</style>
<header><img alt="" src="codic.svg"><h1>Codic ${version}</h1><span>Windows x64</span></header>
<p>Packaged desktop walkthrough · Isolated test profile with simulated sign-in, transcription and model responses. Native browser views are separate from the captured window. Select any screen to inspect it. Use the arrow keys to browse.</p>
<code>Installer SHA-256 · ${checksum}</code>
<nav>${groups.map(([title],i)=>`<a href="#s${i}">${title}</a>`).join('')}</nav>
${sections.join('')}
<dialog aria-label="Screenshot preview"><img alt=""><footer><strong></strong><button>Previous</button><button>Next</button><button>Close</button></footer></dialog>
<script>
const cards = [...document.querySelectorAll('section a')]
const dialog = document.querySelector('dialog')
const [previous,next,closeButton] = dialog.querySelectorAll('button')
let index = 0
function show(i) {
  index = (i + cards.length) % cards.length
  const card=cards[index]
  dialog.querySelector('img').src = card.href
  dialog.querySelector('img').alt = card.textContent
  dialog.querySelector('strong').textContent = (index+1)+' / '+cards.length+' · '+card.textContent
  if (!dialog.open) dialog.showModal()
}
cards.forEach((card,i)=>card.onclick=e=>{e.preventDefault(); show(i)})
previous.onclick=()=>show(index-1)
next.onclick=()=>show(index+1)
closeButton.onclick=()=>dialog.close()
dialog.onkeydown=e=>{if(e.key==='ArrowLeft') show(index-1); if(e.key==='ArrowRight') show(index+1)}
</script></html>`)
console.log('Wrote', sections.length, 'sections to', target)
