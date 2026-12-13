import {useState} from 'react'
import {Link} from 'react-router-dom'
import SEOHead from '@components/seo/SEOHead'
import './council.css'

const seats=[
 ['Sahadeva','Strategy','Would a smaller pilot answer the same question? Invite a few teams to test the workflow first.'],
 ['Saptarishi','Engineering','Put the change behind a flag. Ensure the previous version still reads any newly saved data.'],
 ['Yudhishthira','Evidence','What is the current error rate? Define a baseline before drawing conclusions from a pilot.'],
 ['Bheem','Operations','Assign a support contact, document rollback steps and agree on when to stop the pilot.']
]
export default function CouncilModePage(){
  const [index,setIndex]=useState(0)
  return <main className="council-page">
    <SEOHead title="Council Mode — Codeva" description="Ask four model roles to consider one question, then read a synthesis of the available replies." path="/council-mode"/>
    <div className="cv-wrap">
      <section><div><small>Codeva / Council Mode</small><h1>Give a decision<br/><em>more angles.</em></h1>
        <p>Send one question to four model roles in parallel. Read the combined answer, then expand the individual replies to see where they differ.</p>
        <Link className="cv-pill" to="/chat?mode=council">Try Council Mode ↗</Link></div>
        <div className="council-example">
          <small>Example discussion</small>
          <h2>Should we roll out the new checkout to everyone?</h2>
          <div>{seats.map(([name,role],i)=><button key={name} aria-pressed={index===i} onClick={()=>setIndex(i)}>{role}</button>)}</div>
          <blockquote key={index} aria-live="polite"><b>{seats[index][0]}</b>{seats[index][2]}</blockquote>
          <small>Combined answer</small><p>Start with a small pilot. Compare failures with the current checkout and have a rollback owner ready before expanding.</p>
        </div>
      </section>
      <section><h2>When to use Council</h2><div>
        <details open><summary>Planning a change</summary><p>Include the options, constraints and decision deadline. Ask each role to identify a trade-off and state its assumptions.</p></details>
        <details><summary>What if a model is unavailable?</summary><p>Codeva combines the replies it receives. A single reply can appear on its own. If none arrive, the service can try a fallback model.</p></details>
        <details><summary>Where does my question go?</summary><p>Several model providers may process your prompt and conversation context. Remove sensitive information before sending. Check important facts independently.</p></details>
      </div></section>
    </div>
  </main>
}
