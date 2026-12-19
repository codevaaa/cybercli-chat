import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ArrowUpRight, ChartColumn, Cloud, CodeXml, FileText,
  Layers3, Laptop, LockKeyhole, MonitorDown, Network, PenLine,
  Presentation, ScanSearch, Server, SlidersHorizontal, Zap,
} from 'lucide-react'

export function ReleaseNotice() {
  return (
    <aside className="desk-release">
      <Link to="/codic#codic-preview">
        <strong><MonitorDown size={18} aria-hidden/> First public preview is live</strong>
        <span>Codic · An agentic coding workspace from India</span>
        <b>View downloads <ArrowRight size={16} aria-hidden/></b>
      </Link>
    </aside>
  )
}

function Options({ label, items, selected, onSelect }) {
  return (
    <div role="group" aria-label={label} className="desk-options">
      {items.map(([name], index) => (
        <button type="button" key={name} aria-pressed={index === selected} onClick={() => onSelect(index)}>{name}</button>
      ))}
    </div>
  )
}

function Destination({ to, children }) {
  return <Link className="desk-text-link" to={to}>{children} <ArrowUpRight size={16} aria-hidden/></Link>
}

const intents = [
  ['Draft', 'Abhimanyu', PenLine, 'Turn a rough outline into a first draft. Include a sample of your voice.', '/models'],
  ['Analyze', 'Madhav', ScanSearch, 'Weigh two options. Ask what evidence would change the recommendation.', '/madhav'],
  ['Debug', 'Ravan', CodeXml, 'Share one failing example, the expected result and the relevant function.', '/ravan'],
  ['Quick answer', 'Arjun', Zap, 'Ask a focused question and request a one-sentence explanation.', '/models'],
]

export function ModelTuner() {
  const [selected, select] = useState(0)
  const [, name, Icon, hint, url] = intents[selected]
  return (
    <section className="desk-tuner desk-feature" aria-labelledby="desk-model-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><SlidersHorizontal aria-hidden size={17}/> Model finder</span>
          <h2 id="desk-model-title">What’s the <em>task?</em></h2>
          <Options label="Choose a task" items={intents} selected={selected} onSelect={select}/>
        </div>
        <div className="desk-radio">
          <div className="desk-scale" aria-hidden="true"><i style={{left: (selected * 30 + 5) + '%'}}/></div>
          <div aria-live="polite" aria-atomic="true">
            <div className="desk-story" key={name}>
              <h3><Icon size={25} aria-hidden/>{name}</h3>
              <p>{hint}</p>
              <Destination to={url}>{url === '/models' ? 'Browse all models' : 'Explore ' + name}</Destination>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const formats = [
  ['PDF', FileText, 'Workshop handout', 'Give attendees a one-page checklist to print before the session.'],
  ['DOCX', PenLine, 'Facilitator notes', 'Give your co-host an editable agenda with room for comments.'],
  ['PPTX', Presentation, 'Opening slides', 'Introduce the workshop with one key idea per slide.'],
]

export function ArtifactSample() {
  const [selected, select] = useState(0)
  const [type, Icon, title, note] = formats[selected]
  return (
    <section className="desk-formats desk-feature" aria-labelledby="desk-artifact-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><Layers3 aria-hidden size={17}/> Document artifacts</span>
          <h2 id="desk-artifact-title">One workshop.<br/><em>Three formats.</em></h2>
          <p>Ask for a document in chat. When a document preview appears, check the contents and download the file.</p>
          <Options label="Explore example formats" items={formats} selected={selected} onSelect={select}/>
          <Destination to="/chat">Start a draft</Destination>
        </div>
        <div className="desk-pages" aria-live="polite" aria-atomic="true">
          <div key={type} className="desk-print">
            <span className="desk-label"><Icon size={18} aria-hidden/> Example · {type}</span>
            <h3>{title}</h3>
            <p>{note}</p>
            <i aria-hidden="true"/>
          </div>
        </div>
      </div>
    </section>
  )
}

const reports = [
  ['Keyboard', 'The focus moves behind the menu after the last item.'],
  ['Layout', 'At phone width, long menu labels push the close button off screen.'],
  ['Tests', 'Add a test that opens the menu and dismisses it with Escape.'],
]

export function ParallelAgents() {
  const [selected, select] = useState(0)
  return (
    <section className="desk-paper desk-helpers desk-feature" aria-labelledby="desk-helpers-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><Network aria-hidden size={17}/> Parallel agents</span>
          <h2 id="desk-helpers-title">Split the <em>review.</em></h2>
          <p>Enable parallel helpers in Codic and type <code>/swarm</code> before a task. Helpers inspect the project independently. The coordinator collects their findings and handles edits.</p>
          <Destination to="/codic#codic-tour">Try the desktop tour</Destination>
        </div>
        <div className="desk-reports">
          <span className="desk-label">Example task</span>
          <h3>Review the mobile menu</h3>
          <svg viewBox="0 0 300 44" aria-hidden="true" preserveAspectRatio="none">
            <path d="M150 0v44M150 0v10q0 12-12 12H62q-12 0-12 12v10M150 0v10q0 12 12 12h76q12 0 12 12v10" fill="none" stroke="currentColor" pathLength="1"/>
          </svg>
          <Options label="Read a helper report" items={reports} selected={selected} onSelect={select}/>
          <div aria-live="polite"><p className="desk-story" key={selected}>{reports[selected][1]}</p></div>
        </div>
      </div>
    </section>
  )
}

const providers = [
  ['Local server', Laptop, 'Your computer', 'Start a compatible model server on your machine and use its local API address.'],
  ['Hosted API', Cloud, 'Your provider', 'Use the API address from your provider. Check its data policy and billing before sending a prompt.'],
]

export function ProviderPaths() {
  const [selected, select] = useState(0)
  const [, Icon, target, note] = providers[selected]
  return (
    <section className="desk-provider desk-feature" aria-labelledby="desk-providers-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><Server aria-hidden size={17}/> Codic providers</span>
          <h2 id="desk-providers-title">Where does the<br/><em>prompt go?</em></h2>
          <p>In Codic, open Settings → Providers → Add provider. The service you choose receives the conversation, attachments and tool results.</p>
          <Destination to="/codic#codic-preview">Get the desktop preview</Destination>
        </div>
        <div className="desk-paths">
          <Options label="Compare provider setup" items={providers} selected={selected} onSelect={select}/>
          <div aria-live="polite" aria-atomic="true">
            <div className="desk-story" key={target}>
              <div className="desk-route"><span><CodeXml aria-hidden/>Codic</span><i aria-hidden="true"/><span><Icon aria-hidden/>{target}</span></div>
              <p>{note}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const metrics = [
  ['Replies', [12, 8, 15, 9, 18, 4, 6]],
  ['Input tokens', [410, 520, 350, 630, 820, 290, 410]],
  ['Output tokens', [850, 760, 1200, 890, 1700, 230, 540]],
]
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function ActivitySample() {
  const [selected, select] = useState(0)
  const [metric, values] = metrics[selected]
  const peak = Math.max(...values)
  return (
    <section className="desk-activity desk-feature" aria-labelledby="desk-activity-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><ChartColumn aria-hidden size={17}/> Chat usage</span>
          <h2 id="desk-activity-title">See your <em>week.</em></h2>
          <p>Filter chat activity by model, review token counts where providers report them and download your usage as a JSON file.</p>
          <Destination to="/usage">View my usage</Destination>
        </div>
        <div>
          <Options label="Choose a sample metric" items={metrics} selected={selected} onSelect={select}/>
          <div aria-live="polite" aria-atomic="true">
            <h3>Sample week · {values.reduce((a, b) => a + b, 0).toLocaleString('en-US')} {metric.toLowerCase()}</h3>
            <ol className="desk-bars" key={metric}>
              {values.map((value, i) => (
                <li key={weekdays[i]}><span>{weekdays[i]}</span><i style={{height: 95 * value / peak + 'px'}}/>{value}</li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  )
}

const topics = [
  ['Data use', 'What happens to my information?', 'Review the types of information Codeva collects, when it shares data with third parties and how to request access.', '/privacy-policy', 'Read the privacy policy'],
  ['Cookies', 'What does the site store?', 'Check which cookies support sign-in and how to manage your preferences in the browser.', '/cookie-policy', 'Review cookie settings'],
  ['Reporting', 'Found a possible security issue?', 'Check the disclosure policy for the reporting process and what to include in your report.', '/responsible-disclosure-policy', 'Read the disclosure policy'],
]

export function DataGuide() {
  const [selected, select] = useState(0)
  const [, title, note, to, action] = topics[selected]
  return (
    <section className="desk-data desk-paper desk-feature" aria-labelledby="desk-data-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><LockKeyhole aria-hidden size={17}/> Privacy and trust</span>
          <h2 id="desk-data-title">Before you <em>share.</em></h2>
          <Options label="Choose a policy topic" items={topics} selected={selected} onSelect={select}/>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <div className="desk-story" key={title}>
            <h3>{title}</h3>
            <p>{note}</p>
            <Destination to={to}>{action}</Destination>
          </div>
        </div>
      </div>
    </section>
  )
}
