import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, BookOpen, Code2, Monitor, Search, X, MessagesSquare } from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import './guides.css'

function guide(slug, title, intro, href, action, steps, example) {
  return { slug, title, intro, href, action, steps, example }
}

export const collections = [
  { id:'start', title:'Getting started', icon:BookOpen, articles:[
    guide('quick-start-guide','Start your first chat','Turn a rough idea into a first draft, then refine it in the same conversation.','/chat','Start a chat',[
      ['Open a conversation','Sign in and choose New chat. Keep the default model for your first message.'],
      ['Give the model a concrete task','Describe the audience, source material and answer format. Try the sample below with a topic of your own.'],
      ['Refine the answer','Ask for one change at a time. Start a new chat when you switch to an unrelated topic.']
    ],'Draft a three-part outline for a beginner’s guide to composting. Give each section one practical exercise.'),
    guide('creating-your-account','Create an account','Set up a login and check which identity is active.','/auth/signup','Create account',[
      ['Register','Open sign-up with an email you control. If prompted to verify, open the newest link from your inbox.'],
      ['Check your identity','Open Profile after signing in. Check your email before creating projects or connecting Codic.'],
      ['Recover access','For a password account, use Forgot password on the login page. Request a fresh email if the link has expired.']
    ]),
    guide('choosing-your-first-model','Choose a model','Compare models using a short prompt from your own work.','/models','Explore models',[
      ['Define your criteria','Pick one task with a known result. Decide whether accuracy, writing style or response time matters most.'],
      ['Run a fair comparison','Choose a model from the chat composer and send the task. Open a fresh chat and repeat with a second available model.'],
      ['Check the result','Verify specific details against your source. Use the same instructions and context before comparing outputs.']
    ]),
    guide('changelog','Workspace changes','Catch up on the tools available across chat and desktop.','/downloads','Check downloads',[
      ['Chat branches','Use Branch from here on a message to explore another direction without editing the original thread.'],
      ['Council responses','Choose Council in the model picker. Where individual answers are available, expand Council Responses after the reply finishes.'],
      ['Desktop preview','Codic uses a website sign-in handoff. Check Downloads for current package availability before setting up a new machine.']
    ])
  ]},
  { id:'chat', title:'Chat & voice', icon:MessagesSquare, articles:[
    guide('understanding-the-chat-interface','Organize conversations','Find earlier work and keep important chats close.','/chat','Open chat',[
      ['Find a thread','Use Search in the sidebar to find a conversation by a distinctive phrase. Open a result to continue in that thread.'],
      ['Pin work in progress','Use the conversation menu to pin frequently used chats. Unpin when the project wraps up.']
    ]),
    guide('council-mode-deep-dive','Council Mode','Ask several models to weigh the same decision.','/chat','Open chat',[
      ['Select Council','Open the model picker in chat and choose Council. Availability depends on account access.'],
      ['Define the decision','Give every model the same options, constraints and criteria. Ask for points of disagreement.'],
      ['Review the evidence','Wait for the combined reply. If Council Responses appears, expand it and compare the individual reasoning. Verify important claims independently.']
    ],'Compare a live workshop with a recorded course for 20 new hires in three time zones. Explain what would change your recommendation.'),
    guide('conversation-branching','Branch a conversation','Keep the original answer while trying a different approach.','/chat','Open conversations',[
      ['Choose a starting point','Open the conversation and locate the last message you want to keep. Reveal its actions and choose Branch from here.'],
      ['Confirm and continue','Confirm the branch. In the new thread, send the alternative instructions. Reopen the original conversation to compare outcomes.']
    ]),
    guide('custom-personas-system-prompts','Custom instructions','Set a default response style across chats.','/settings','Open settings',[
      ['Choose a repeatable preference','In General, find Custom instructions. Describe a preference that applies to most of your work. Keep project-specific details in the conversation.'],
      ['Try a fresh chat','Send a typical question and review the tone and length. Remove constraints that make answers less useful.']
    ],'Start with a short recommendation. Explain uncommon terms in plain language.'),
    guide('setting-up-voice-chat','Voice chat','Check microphone access and start a voice conversation.','/voice-chat','Open voice chat',[
      ['Check the input','Choose the right microphone in your device settings. Open voice chat and allow microphone access when prompted.'],
      ['Test one sentence','Speak a short phrase. If the browser blocks recording, review site permissions, close other recording apps and reload.']
    ])
  ]},
  { id:'desktop', title:'Codic & extensions', icon:Monitor, articles:[
    guide('codic-sign-in','Connect Codic','Use your website account to start a desktop session.','/codic/account','Open Codic account',[
      ['Start on desktop','Choose Continue with Codeva or Create account in the desktop app. Use email or Google in the browser tab it opens. Signing in on the homepage alone cannot connect the app.'],
      ['Finish in your browser','Use the same browser profile for email verification. Wait for “Codic is connected”. The website shows this after the app confirms it saved the session.'],
      ['If Chrome blocks the return','Check that all eight characters match the code in Codic. Only then choose Connect this computer. If the codes differ or you did not start the request, cancel it.'],
      ['If the app still says waiting','Try Open Codic. If needed, choose Copy sign-in link on the confirmation page and Paste sign-in link in the waiting app. Keep that link private. It expires in two minutes. If the link expired, start again from Codic.'],
      ['Check your session','Close and reopen Codic. A pending request can resume for 15 minutes. Once connected, the app saves your session using device encryption. If access expires or your device is removed, sign in again.'],
      ['Open a folder','Select a local project. When sharing a machine, finish active work before signing out. Signing out ends agent runs and terminal sessions.']
    ]),
    guide('codic-updates','Check desktop updates','Find the current release and understand unavailable updates.','/downloads/codic','Check availability',[
      ['Using a preview','Download the installer for your operating system and processor. Preview releases use manual downloads. The version sequence restarted at 0.0.1, so an older 0.2.x test build will not automatically switch. Back up your project before installing.'],
      ['Check from Codic','On Windows, choose Help → Check for updates or open Settings → Updates. If the check fails, reconnect and try again.'],
      ['Read the result','A missing release means no update is published on that channel. Unsigned previews may have automatic updates disabled. Check the official downloads page before installing.']
    ]),
    guide('chrome-extension-setup','Browser extension','Use selected page text as the basis for an edit.','/chrome-extension','Explore extension',[
      ['Check availability','Open the extension page and check installation options. After installing, pin the extension in your browser and sign in.'],
      ['Test a small edit','Select a short paragraph on an ordinary web page. Request a shorter version and check names, numbers and meaning before using the result.']
    ])
  ]},
  { id:'api', title:'Developer API', icon:Code2, articles:[
    guide('authentication-api-keys','API keys','Authenticate a server request with a bearer key.','/api-keys','Manage API keys',[
      ['Create a key','Open API Keys and create a separate key for each service. Copy it into a server-side secret store.'],
      ['Send the key','Set the Authorization header to Bearer followed by a space and the key. Keep credentials out of browser bundles, repositories and screenshots.'],
      ['Replace an exposed key','Revoke it in API Keys, update your service with a new key and verify a request from the server.']
    ]),
    guide('chat-completions-endpoint','Chat completions','Send messages to POST /v1/chat/completions.','/api-keys','Get a key',[
      ['Prepare a request','Set CODEVA_ORIGIN to your API host without a trailing slash or path. Set CODEVA_API_KEY in the shell environment. The messages array must contain at least one entry.'],
      ['Read the response','For a successful non-streaming request, read choices[0].message.content. If authentication fails, check the bearer header and key status.']
    ],`curl "$CODEVA_ORIGIN/v1/chat/completions" \\
  -H "Authorization: Bearer $CODEVA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"messages":[{"role":"user","content":"Explain a queue."}]}'`),
    guide('streaming-sse-responses','Stream responses','Read server-sent events as a completion arrives.','/docs/chat-completions-endpoint','See request example',[
      ['Enable streaming','Include "stream": true in the JSON request body. Check the HTTP status before reading the text/event-stream response.'],
      ['Buffer incomplete events','Decode UTF-8 incrementally. Split on blank lines and keep unfinished data between reads. Strip the data: prefix before parsing.'],
      ['Handle completion','Stop on [DONE]. For JSON events, handle error first and append choices[0].delta.content when present. An empty final delta is normal.']
    ]),
    guide('rate-limits-quotas','Usage and limits','Distinguish a temporary slowdown from a depleted balance.','/usage','View usage',[
      ['Check your account','Confirm the account and plan in the usage dashboard. Review the error response for any credit or quota message.'],
      ['Reduce request bursts','For temporary HTTP 429 responses, honor Retry-After when supplied. Bound retries and increase the delay between attempts.'],
      ['Resolve persistent failures','If credits are exhausted, check billing before retrying. Avoid resending a partial completion automatically.']
    ])
  ]}
]

export default function DocsPage() {
  const [params,setParams] = useSearchParams()
  const q = params.get('q') || ''
  const selected = collections.find(c=>c.id===params.get('topic'))
  const words = q.toLowerCase().trim().split(/\s+/)
  const groups = (selected ? [selected] : collections).map(group=>({
    ...group, articles:group.articles.filter(a=>{
      const text = [group.title,a.title,a.intro,...a.steps.flat(),a.example].join(' ').toLowerCase()
      return words.every(w=>text.includes(w))
    })
  })).filter(g=>g.articles.length)
  const count = groups.reduce((sum,c)=>sum+c.articles.length,0)
  function update(key,value) {
    const next = new URLSearchParams(params)
    if(value) next.set(key,value)
    else next.delete(key)
    setParams(next,{replace:true,preventScrollReset:true})
  }
  return <div className="gd">
    <SEOHead title="Codeva documentation" description="Learn chat, Council Mode, Codic and the Codeva API." path="/docs"/>
    <header className="gd-mast">
      <div><small>Codeva / Documentation</small><h1>Field guides.</h1>
        <p>Learn the workspace, connect Codic or make your first API call.</p>
        <label className="gd-search"><Search size={18}/><input type="search" aria-label="Search documentation" placeholder="Search guides and examples" value={q} onChange={e=>update('q',e.target.value)}/>
          {q && <button aria-label="Clear search" onClick={()=>update('q','')}><X size={16}/></button>}
        </label>
      </div>
      <div className="gd-stack" aria-hidden="true">{collections.map(({icon:Icon,id},i)=><i key={id} style={{'--i':i}}><Icon size={36}/>0{i+1}</i>)}</div>
    </header>
    <nav aria-label="Filter by topic" className="gd-tabs">{[{id:'',title:'All guides'},...collections].map(c=><button key={c.id} aria-pressed={(selected?.id||'')===c.id} onClick={()=>update('topic',c.id)}>{c.title}</button>)}</nav>
    <div role="status" className="gd-count">{count} {count===1?'guide':'guides'}{!count && <button onClick={()=>setParams({})}>Clear filters</button>}</div>
    {groups.map(({id,articles,title,icon:Icon})=><section key={id} className="gd-set">
      <h2><Icon/>{title}</h2><div>{articles.map(a=><Link to={'/docs/'+a.slug} key={a.slug}><div><strong>{a.title}</strong><p>{a.intro}</p></div><ArrowUpRight size={18}/></Link>)}</div>
    </section>)}
    <Link className="gd-link" to="/docs/vscode-extension">VS Code extension documentation <ArrowUpRight size={16}/></Link>
  </div>
}
