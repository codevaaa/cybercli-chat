import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Download, ShieldCheck} from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import './kaliReview.css'

const checks=[
 ['Access','List the owners of privileged accounts.','Confirm each account still needs its assigned roles.','Record the date of the next access review.'],
 ['Privacy','Identify the data collected in logs.','Confirm sensitive fields are excluded.','Assign a retention period and a deletion owner.'],
 ['Recovery','Confirm the last successful backup date.','Record the outcome of a restore drill.','Name a primary and backup incident contact.']
]
export default function KaliKalPage(){
  const [done,update]=useState([])
  const [tab,select]=useState(0)
  const report=checks.map(([title,...items])=>'## '+title+'\n'+items.map(item=>'- ['+(done.includes(item)?'x':' ')+'] '+item).join('\n')).join('\n\n')
  return <main className="kk-guide">
    <SEOHead path="/kali-kal" title="Kali Kal — Security review checklist" description="Review account access, privacy and recovery planning with a downloadable team checklist."/>
    <div className="cv-wrap">
      <section>
        <span><ShieldCheck/> Kali Kal / Security review</span>
        <h1>Is your team<br/><em>prepared?</em></h1>
        <p>Check who has access, what data you keep and how to recover after an incident. Take the remaining items into your team meeting.</p>
        <Link to="/chat">Open chat ↗</Link>
      </section>
      <section className="kk-sheet">
        <div className="flex items-center justify-between"><h2>Review checklist</h2><output>{done.length} / 9</output></div>
        <progress value={done.length} max="9" aria-label="Items reviewed"/>
        <div className="flex gap-1">{checks.map(([title],i)=><button key={title} aria-pressed={i===tab} onClick={()=>select(i)}>{title}</button>)}</div>
        {checks[tab].slice(1).map(item=><label key={item}><input type="checkbox" checked={done.includes(item)} onChange={()=>update(prev=>prev.includes(item)?prev.filter(x=>x!==item):[...prev,item])}/>{item}</label>)}
        <p>Checks stay on this page until you leave. Download all three sections to keep your progress.</p>
        <a download="security-review.md" href={'data:text/markdown;charset=utf-8,'+encodeURIComponent(report)}><Download size={18}/> Download checklist</a>
      </section>
    </div>
  </main>
}
