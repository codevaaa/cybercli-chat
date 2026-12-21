import {useState} from 'react'
import {Link} from 'react-router-dom'
import {Atlas,Group,Paths} from './Atlas'

const answers=[
  ['Account','How do I start using Codeva?','Create an account, follow any email verification instructions and sign in with the same method on each device.','/auth/signup'],
  ['Account','How do I change my response language?','Open General in Settings, select a language, then send a new message. Voice recognition also uses this preference. Browser support varies by language.','/settings'],
  ['Account','How can I review my plan?','Open Billing to check your subscription. Compare your current usage with your plan limits before changing plans.','/settings/billing'],
  ['Codic','How do I sign in on desktop?','Start inside Codic and use email or Google in the tab it opens. Wait for “Codic is connected”. If asked, compare all eight characters before choosing Connect this computer.','/docs/codic-sign-in'],
  ['Codic','Why does my custom endpoint fail?','Use the base URL published by your provider. A 404 during discovery can mean that model listing uses a different path. Check for a repeated version segment and use a model ID your account can access.','/status'],
  ['Developers','Where do I create a key?','Create a key in API keys, store it in a server secret and use separate keys for test and production. Revoke exposed keys and replace them in every deployment.','/api-keys'],
  ['Developers','How do I connect VS Code?','Install the CyberCoder extension, open the command palette and run CyberCoder: Sign In. Open a trusted folder before starting a chat.','/docs/vscode-extension'],
  ['Developers','How do I check a request?','Try the smallest example in the playground. Check your chosen model, the response and request duration before adding more context.','/playground'],
  ['Chat & voice','What happens when I reach a limit?','Review usage for the feature you were using. Wait for the reset shown there before retrying. Repeating requests may consume more of your allowance.','/usage-limit-best-practices'],
  ['Chat & voice','Where is voice mode?','Select the waveform next to the chat composer. Pick a voice, start the conversation and grant microphone access. The microphone icon in chat is for dictation.','/voice-chat'],
  ['Chat & voice','Why is my microphone silent?','Check the input device and site permission in your browser. Close other apps using the microphone, then start a fresh voice session.','/chat?settings=voice'],
]
export default function HelpPage(){
  const [query,search]=useState('')
  const [topic,select]=useState('All')
  const results=answers.filter(([group,q,a])=>(topic==='All'||topic===group)&&[group,q,a].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <Atlas category="Support / Help center" path="/help" title="How can we help?" summary="Find a setting, connect a tool or get a conversation working again." actions={[['Service status','/status'],['Contact us','/contact']]}>
    <Group title="Find an answer">
      <input aria-label="Search help" type="search" value={query} onChange={e=>search(e.target.value)} placeholder="Try “microphone”, “API key” or “Codic”"/>
      <div className="at-tabs">{['All',...new Set(answers.map(row=>row[0]))].map(group=><button key={group} aria-pressed={topic===group} onClick={()=>select(group)}>{group}</button>)}</div>
      <p className="mt-6" role="status">{results.length} {results.length===1?'answer':'answers'}</p>
      {!results.length&&<button onClick={()=>{search('');select('All')}}>Clear filters</button>}
      {results.map(([,q,a,to])=><details key={q}><summary>{q}</summary><p>{a} <Link className="at-note" to={to}>Open {to} ↗</Link></p></details>)}
    </Group>
    <Group title="More ways to get help"><Paths items={[['Read the docs','Explore installation and API guides.','/docs'],['Review usage','See your account activity and limits.','/settings/usage'],['Report a problem','Include the product, time and error message. Remove private information first.','/contact']]}/></Group>
  </Atlas>
}
