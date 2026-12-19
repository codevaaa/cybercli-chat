import {useState} from 'react'
import {Atlas,Group,Paths} from './Atlas'

const guide=[
 ['conversation-planning','Plan the conversation','Start with the decision you need to make. When you switch topics, start a new thread with only the relevant findings. Older messages can add input to each turn.'],
 ['specific-concise','Set a useful boundary','Try “Summarize the attached release notes in five bullets for a support team. Flag any action required before Friday.” The output length and audience give the answer a stopping point.'],
 ['search-memory','Choose the right context','Search previous chats for the accepted decision. Copy the short conclusion and verify that any saved preferences still apply. Use web research when the answer depends on fresh evidence.'],
 ['batch-requests','Group related requests','Ask for the title, summary and tags for one article together. Keep unrelated documents separate so you can check each answer independently.'],
 ['edit-prompts','Review before sending','Check names, dates and attachments. A small correction to an existing request can still require a new generation. Cancel a response early if it is heading in the wrong direction.'],
 ['knowledge-bases','Keep project material focused','Attach the relevant section and give its filename. Replace outdated drafts and remove secrets. Ask the assistant which passages informed its answer.'],
 ['monitor-consumption','Measure one change','Record the allowance before and after a typical request. Change one variable, such as output length. Compare the results in the same reset window. Token counts and plan allowances can use different units.'],
 ['coding-tips','Narrow a coding task','Provide the failing test, expected output and smallest relevant function. Ask for a patch and a verification step. Review diffs before asking for another pass.']
]
export default function UsageLimitBestPracticesPage(){
  const [checked,set]=useState([])
  return <Atlas path="/usage-limit-best-practices" category="Help center / Usage" title="Make each request count" summary="Work through this checklist before a long session. Your selections last until you leave this page." actions={[['Review usage','/settings/usage'],['Compare plans','/pricing']]}>
    <Group title="Your session checklist">
      <p role="status">{checked.length} of {guide.length} reviewed</p>
      <progress style={{width:'100%',accentColor:'#d97757'}} value={checked.length} max={guide.length}/>
      {guide.map(([id,title,text],i)=><div key={id} id={id} className="at-row" style={{gridTemplateColumns:'auto 1fr',scrollMarginTop:100}}>
        <input type="checkbox" style={{width:21,height:21,accentColor:'#d97757'}} aria-label={title} checked={checked.includes(id)} onChange={e=>set(e.target.checked?[...checked,id]:checked.filter(k=>k!==id))}/>
        <div><strong><a href={'#'+id}>{i+1}. {title}</a></strong><p>{text}</p></div>
      </div>)}
      <button className="mt-6" onClick={()=>set([])}>Reset checklist</button>
    </Group>
    <Group title="Already at a limit?"><Paths items={[['Check the reset','Use the time shown in your account. Repeated retries can extend the delay.','/settings/usage'],['Check service health','A provider error may be unrelated to your remaining allowance.','/status'],['Still stuck?','Share the time and error code with support.','/contact']]}/></Group>
  </Atlas>
}
