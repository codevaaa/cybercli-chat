import { useState } from 'react'
import { ArrowRight, Check, Files, Globe2, Layers3, PawPrint, RotateCcw, ShieldCheck, Plug, BookOpen } from 'lucide-react'

const views = [
  { name: 'Review edits', icon: Files, title: 'Read the change before it lands.', copy: 'Open a local project in Review edits mode. Ask Codic to trace a bug, check its proposed change, then approve it or send it back.', content: Review },
  { name: 'Parallel agents', icon: Layers3, title: 'One question, up to eight specialists.', copy: 'Set Parallel helpers under Settings → Providers. Type /swarm followed by your task to use the whole team for one turn. Helpers read the project in parallel. The coordinator checks their reports and owns any edits.', content: Swarm },
  { name: 'Browser', icon: Globe2, title: 'Point to the problem.', copy: 'Open Chromium beside the conversation. Capture the page and pin a comment to a specific spot. Review the screenshot before sending it with your prompt.', content: Browser },
  { name: 'Mini & Pets', icon: PawPrint, title: 'Keep an eye on your task.', copy: 'Choose Show pet in the account menu. Follow progress and draft a new chat without switching windows. Create a companion in Settings → Mini & Pets, or keep just the mini controls.', content: Pets },
  { name: 'Providers', icon: Plug, title: 'Choose where your chat goes.', copy: 'In Settings → Providers, choose Add provider. Connect a compatible Chat Completions API or a local model. Your key stays encrypted on this device. Your selected provider receives the conversation, attachments and tool results and handles its own billing.', content: Providers },
  { name: 'Skills', icon: BookOpen, title: 'Give the agent a playbook.', copy: 'Type /skill: in the composer to pick a guide for one turn. Bring your own guides from ~/.agents/skills in Settings → Skills. Codic gives imported copies a codic- prefix and preserves your local edits when you refresh.', content: Skills },
]

function Providers() {
  const [stage,setStage]=useState(0)
  const stages=[
    ['Provider','Custom API Endpoint','Choose a local server or a compatible cloud service.'],
    ['Identity','Workbench · local','Pick a display name and a unique instance ID.'],
    ['Config','http://127.0.0.1:11434/v1','Enter your API base URL. Leave Models blank for discovery or enter model IDs separated by commas.'],
  ]
  const [name,example,note]=stages[stage]
  return <>
    <div className="codic-controls">{stages.map(([label],i)=><button key={label} type="button" className={stage===i?'codic-yes':''} aria-pressed={stage===i} onClick={()=>setStage(i)}>{i+1} {label}</button>)}</div>
    <p className="codic-user"><code>{example}</code></p>
    <p aria-live="polite">{note}</p>
    <div className="codic-controls"><small>{name} preview</small><button type="button" onClick={()=>setStage((stage+1)%3)}>{stage===2?'Start over':'Next step'} <ArrowRight size={14}/></button></div>
  </>
}

function Skills() {
  const [guide,setGuide]=useState('map-project')
  const guides={
    'map-project':'Trace checkout from the cart to the database.',
    'review-diff':'Check my cart changes for regressions.',
    'accessibility':'Check keyboard navigation through checkout.',
  }
  return <>
    <div className="codic-controls">{Object.keys(guides).map(id=><button key={id} type="button" aria-pressed={guide===id} className={guide===id?'codic-yes':''} onClick={()=>setGuide(id)}>{id}</button>)}</div>
    <p className="codic-user" aria-live="polite"><code>/skill:{guide}</code> {guides[guide]}</p>
    <p className="codic-footnote">The guide and relevant notes go to the selected model when you send the message. The agent keeps your current permissions.</p>
  </>
}

function Review() {
  const [result, setResult] = useState('')
  return <>
    <p className="codic-user">Keep the cart total visible when it’s zero.</p>
    <p>The price check skips zero. I’ll check for missing values instead.</p>
    <div className="codic-diff">
      <div>src/Cart.tsx <span>+1 &nbsp; −1</span></div>
      <code>− if (!total) return null</code>
      <code>+ if (total == null) return null</code>
    </div>
    <div className="codic-controls" aria-live="polite">
      {result ? <><Check size={16}/>{result}<button type="button" onClick={() => setResult('')}><RotateCcw size={14}/> Reset</button></> :
        <><ShieldCheck size={16}/>Apply this edit?<button type="button" onClick={() => setResult('Edit declined')}>Decline</button><button type="button" className="codic-yes" onClick={() => setResult('Edit approved')}>Approve</button></>}
    </div>
  </>
}

const roles = ['Research', 'Plan', 'Code review', 'Architecture', 'Testing', 'Accessibility', 'Performance', 'Integration']

function Swarm() {
  const [limit, setLimit] = useState(3)
  return <>
    <p className="codic-user">/swarm Review the checkout flow</p>
    <label className="codic-limit">Parallel helpers
      <input type="range" min="0" max="8" value={limit} onChange={event => setLimit(Number(event.target.value))} />
      <output>{limit || 'Off'}</output>
    </label>
    <div className="codic-roles">{roles.map((name, index) => <span key={name} data-active={index < limit}>{name}</span>)}</div>
    <p className="codic-footnote" aria-live="polite">{limit ? `${limit} read-only ${limit === 1 ? 'report' : 'reports'} → 1 coordinator response` : 'Enable helpers to run /swarm.'}</p>
  </>
}

function Browser() {
  const [tag, setTag] = useState(null)
  return <div className="codic-browser">
    <div>
      <h4>Attach a screenshot</h4>
      <p aria-live="polite">{tag ? `Your pin is ${tag.x}% from the left and ${tag.y}% from the top.` : 'Click a spot on this sample page to pin a comment.'}</p>
      {tag && <button type="button" onClick={() => setTag(null)}>Clear pin</button>}
    </div>
    <button type="button" className="codic-sample" aria-label="Place a comment pin on the sample page"
      onClick={event => {
        const rect = event.currentTarget.getBoundingClientRect()
        setTag(event.detail ? { x: Math.round(100 * (event.clientX - rect.left) / rect.width), y: Math.round(100 * (event.clientY - rect.top) / rect.height) } : { x: 50, y: 50 })
      }}>
      <span><Globe2 size={13}/> localhost</span><strong>Field notes.</strong><i>Read the journal <ArrowRight size={13}/></i>
      {tag && <b style={{left: tag.x + '%',top: tag.y + '%'}}>1</b>}
    </button>
  </div>
}

function Pets() {
  return <a className="codic-pets" href="/codic/pets-gallery.png" target="_blank" rel="noopener noreferrer">
    <img src="/codic/pets-gallery.png" width="1360" height="860" alt="Open the Mini & Pets gallery screenshot with Codi, Inky, Ember and Pippin in a new tab"/>
  </a>
}

export default function Tour() {
  const [selected, setSelected] = useState(0)
  const { title, copy, content: Content } = views[selected]
  return (
    <section id="codic-tour" aria-label="Codic desktop walkthrough" className="codic-tour">
      <div className="codic-tour-heading">
        <h2>Inside Codic</h2>
        <div className="codic-picker" role="group" aria-label="Choose a feature">
          {views.map(({ name, icon: Icon }, index) => (
            <button key={name} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}>
              <Icon size={16} aria-hidden="true"/>{name}
            </button>
          ))}
        </div>
      </div>
      <div className="codic-tour-frame">
        <div aria-live="polite"><h3>{title}</h3><p>{copy}</p></div>
        <div className="codic-demo">
          <div className="codic-demo-bar"><img src="/codic/logo.svg" alt="" width="21" height="21"/>Codic<span>{Content === Pets ? 'Desktop preview' : 'Interactive example'}</span></div>
          <div className="codic-demo-content" key={selected}><Content /></div>
        </div>
      </div>
    </section>
  )
}
