import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Atlas,Group,Paths} from './Atlas'

const research=[
 ['Compare','Compare a phased rollout with a single release for a small team. List risks, reversible steps and what would change your recommendation.','Look for a clear decision criterion and a way to reverse the change.'],
 ['Question','A team recorded fewer errors after an update. List three alternative explanations and the evidence needed to rule each out.','Check whether the analysis accounts for traffic and sampling changes.'],
 ['Plan','Design a one-week experiment to compare two onboarding flows. Specify a primary metric and a stopping rule.','Verify that the proposed sample is realistic for your traffic.']
]
const coding=[
 ['Explain','Explain why [1, 2, 10].sort() gives an unexpected order in JavaScript. Show a fix that leaves the input unchanged.','Run it with duplicates and negative values. Check the original array.'],
 ['Refactor','Replace a chain of repeated user lookups with a Map in TypeScript. Explain how you handle duplicate IDs.','Check which record wins on duplicates and whether the order changes.'],
 ['Test','Write table-driven tests for a function that splits a list into chunks. Include empty input, an uneven last chunk and invalid sizes.','Check that invalid inputs terminate and produce a documented error.']
]
export default function ModelWorkspace({name}){
  const [index,set]=useState(0)
  const isCode=name==='Ravan'
  const slug=name.toLowerCase()
  const examples=isCode?coding:research
  const [,prompt,review]=examples[index]
  const params=new URLSearchParams({model:'codeva/'+slug,prompt})
  return <Atlas category={isCode?'Codeva / Coding':'Codeva / Analysis'} title={name} path={'/'+slug} art={isCode?'computer':'brain'}
    summary={isCode?'Turn a failing example into a focused patch. Walk through the behavior, review the edit and test the edge cases.':'Bring a decision into focus. Compare options, separate evidence from assumptions and plan the next experiment.'}
    actions={[[isCode?'Explore Codic':'Open playground',isCode?'/codic':'/playground'],['Compare models','/models']]}>
    <Group title="Try a worked prompt">
      <div className="at-tabs">{examples.map(([label],i)=><button key={label} aria-pressed={index===i} onClick={()=>set(i)}>{label}</button>)}</div>
      <div aria-live="polite"><pre style={{whiteSpace:'pre-wrap'}}>{prompt}</pre><p>{review}</p></div>
      <div className="at-actions"><Link to={'/playground?'+params}>Edit in playground ↗</Link></div>
    </Group>
    <Group title={isCode?'From diff to decision':'From question to evidence'}>
      <Paths items={isCode?[['Scope','Share one failing input, the expected output and the smallest relevant function.'],['Review','Check the diff for unrelated edits and changes to public interfaces.'],['Validate','Run the focused test, then run the rest of the suite before merging.']]:[['Frame','Write the decision, time horizon and constraints in one paragraph.'],['Challenge','Ask what information would reverse the leading recommendation.'],['Verify','Trace important claims back to their sources before acting on them.']]}/>
    </Group>
    <Group title="Access and routing"><p>{name} is a Codeva model selection. The underlying provider can change with server configuration. The playground checks your account access before you send a prompt.</p><div className="at-actions"><Link to="/status">Providers & status</Link><Link to={isCode?'/madhav':'/ravan'}>Explore {isCode?'Madhav':'Ravan'}</Link></div></Group>
  </Atlas>
}
