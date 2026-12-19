import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ArrowUpRight, AudioLines, Boxes, Check, FileCode2, FolderOpen,
  GitBranch, Globe2, MessagesSquare, Monitor, SquareTerminal, Workflow,
} from 'lucide-react'
import SEOHead, { StructuredData } from '@components/seo/SEOHead'
import HomeComputer from './HomeComputer'
import { VoicePreview, ProjectPreview, BrowserPreview, WorkflowTemplates, Questions } from './HomeSections'
import { ReleaseNotice, ModelTuner, ArtifactSample, ParallelAgents, ProviderPaths, ActivitySample, DataGuide } from './HomeShowcase'
import './home.css'

const modes = [
  {
    name: 'Chat', icon: MessagesSquare, title: 'Chat with', detail: 'many minds.',
    description: 'Bring a question or a file to Codeva. Choose an AI model, compare answers, and follow up in the same conversation.',
    primary: ['Start a chat', '/chat'], secondary: ['Explore models', '/models'],
  },
  {
    name: 'Code', icon: SquareTerminal, title: 'Work on', detail: 'real code.',
    description: 'Open a local project in Codic. Ask agents to trace a bug, inspect the proposed changes, and decide what to keep.',
    primary: ['Meet Codic', '/codic'], secondary: ['Developer tools', '/developers'],
  },
  {
    name: 'Browse', icon: Globe2, title: 'Ask about', detail: 'this page.',
    description: 'Select a passage in Chrome to get an explanation, draft a reply, or compare a rewrite with the original.',
    primary: ['Get the extension', '/chrome-extension'], secondary: ['Read the docs', '/docs'],
  },
]

const workspace = [
  [MessagesSquare, 'Council Mode', 'Compare answers', '/council-mode'],
  [AudioLines, 'Voice chat', 'Talk through an idea', '/voice-chat'],
  [FolderOpen, 'Projects', 'Keep related files together', '/projects'],
  [Workflow, 'Workflows', 'Repeat a sequence of tasks', '/workflows'],
]

const examples = [
  ['Planning', 'How should we roll out a new app?',
    'Start with a small group so support can follow up with each person.',
    'Pick a measurable sign of trouble before you launch.',
    'Invite one team first. Track failed sign-ins and pause the rollout if failures rise.'],
  ['Design', 'What belongs on an empty dashboard?',
    'Let people start a project in one click.',
    'Show a finished project so people can see what’s possible.',
    'Lead with a “Create project” button and put a sample project alongside it.'],
  ['Writing', 'How can we shorten a release announcement?',
    'Open with the change people will notice.',
    'Give existing users a clear way to find migration steps.',
    'Use one sentence to describe the change, then link to the migration guide.'],
]

function Hero() {
  const [selected, setSelected] = useState(0)
  const mode = modes[selected]
  return (
    <section className="desk-stage" data-mode={mode.name} aria-label="Explore Codeva">
      <div className="cv-wrap desk-hero">
        <div className="desk-intro">
          <div className="desk-label"><i/> Codeva AI workspace</div>
          <div aria-live="polite" aria-atomic="true">
            <div key={mode.name} className="desk-story">
              <h1>{mode.title}<br/><em>{mode.detail}</em></h1>
              <p>{mode.description}</p>
              <div className="desk-actions">
                <Link className="desk-button" to={mode.primary[1]}>{mode.primary[0]}<ArrowRight size={18}/></Link>
                <Link to={mode.secondary[1]}>{mode.secondary[0]}<ArrowUpRight size={16}/></Link>
              </div>
            </div>
          </div>
        </div>
        <div className="desk-machine">
          <div className="desk-sun" aria-hidden="true"/>
          <HomeComputer mode={mode.name}/>
          <div className="desk-controls" role="group" aria-label="Switch computer mode">
            {modes.map(({ name, icon: Icon }, i) => (
              <button key={name} aria-pressed={i === selected} onClick={() => setSelected(i)}>
                <Icon aria-hidden size={17}/>{name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function Council() {
  const [selected, setSelected] = useState(0)
  const [, question, first, second, result] = examples[selected]
  return (
    <section className="desk-paper">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><Boxes size={17}/> Council Mode</span>
          <h2>Where do the<br/>models <em>agree?</em></h2>
          <p>Ask several models the same question. Compare their suggestions, then see how they fit together in one answer.</p>
          <Link className="desk-text-link" to="/council-mode">Explore Council Mode <ArrowUpRight size={17}/></Link>
        </div>
        <div className="desk-sample">
          <div role="group" aria-label="Council examples" className="desk-choices">
            {examples.map(([topic], i) => (
              <button key={topic} aria-pressed={i === selected} onClick={() => setSelected(i)}>{topic}</button>
            ))}
          </div>
          <div aria-live="polite" aria-atomic="true">
            <div key={question} className="desk-story">
              <div className="desk-label">Example question</div>
              <h3>{question}</h3>
              <div className="desk-fork">
                <p><strong>Model A</strong>{first}</p>
                <p><strong>Model B</strong>{second}</p>
              </div>
              <svg viewBox="0 0 500 40" aria-hidden="true" preserveAspectRatio="none">
                <path d="M125 0v10q0 10 10 10h230q10 0 10-10V0M250 20v20" stroke="currentColor" fill="none"/>
              </svg>
              <p className="desk-answer"><strong>Combined answer</strong>{result}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function CodicPreview() {
  const [showPatch, setShowPatch] = useState(true)
  return (
    <section className="cv-wrap desk-split desk-codic">
      <div>
        <span className="desk-label"><Monitor size={17}/> Codic desktop</span>
        <h2>Look inside<br/><em>the change.</em></h2>
        <p>Ask Codic to find a bug in your local project. Review the proposed fix line by line before you apply it.</p>
        <Link className="desk-text-link" to="/codic">Try the Codic tour <ArrowUpRight size={17}/></Link>
      </div>
      <div className="desk-editor">
        <div className="desk-editor-bar"><GitBranch size={16}/> example / shopping-cart</div>
        <div className="desk-editor-body">
          <span className="desk-label">Example review</span>
          <h3>Why can my cart show a negative quantity?</h3>
          <div className="desk-choices" role="group" aria-label="Review the example fix">
            <button aria-pressed={!showPatch} onClick={() => setShowPatch(false)}>Original</button>
            <button aria-pressed={showPatch} onClick={() => setShowPatch(true)}>Proposed fix</button>
          </div>
          <div className="desk-file"><FileCode2 size={16}/> cart.js</div>
          <div aria-live="polite">
            <pre><code>{'  function removeOne(count) {\n'}{showPatch
              ? <b>+   return Math.max(0, count - 1)</b>
              : <s>−   return count - 1</s>}{'\n  }'}</code></pre>
            <p><Check size={18}/>{showPatch ? 'The count stays at zero when the cart is empty.' : 'Subtracting one from zero gives a count of −1.'}</p>
          </div>
        </div>
      </div>
    </section>
  )
}

export default function HomePage() {
  return (
    <div className="cv-home desk">
      <SEOHead title="Codeva — AI chat, coding and browser tools" description="Compare AI models, work on local projects in Codic and get writing help in your browser." path="/" structuredData={[StructuredData.organization(), StructuredData.website()]}/>
      <ReleaseNotice/>
      <Hero/>
      <nav aria-label="Workspace tools" className="cv-wrap desk-tools">
        {workspace.map(([Icon, name, detail, url]) => (
          <Link key={name} to={url}><Icon size={23}/><span>{name}<small>{detail}</small></span><ArrowUpRight size={17}/></Link>
        ))}
      </nav>
      <ModelTuner/>
      <Council/>
      <VoicePreview/>
      <ProjectPreview/>
      <ArtifactSample/>
      <BrowserPreview/>
      <CodicPreview/>
      <ParallelAgents/>
      <ProviderPaths/>
      <WorkflowTemplates/>
      <ActivitySample/>
      <section className="desk-develop">
        <div className="cv-wrap desk-split">
          <div>
            <span className="desk-label"><SquareTerminal size={17}/> For developers</span>
            <h2>Try a prompt.<br/><em>Build with it.</em></h2>
            <div className="desk-actions">
              <Link className="desk-button" to="/playground">Open playground <ArrowRight size={17}/></Link>
              <Link to="/docs">Read the docs <ArrowUpRight size={16}/></Link>
            </div>
          </div>
          <nav aria-label="Product resources">
            {[['All features', '/features'], ['Model catalog', '/models'], ['Plans and pricing', '/pricing'], ['API reference', '/api-reference']].map(([label, url]) => (
              <Link key={url} to={url}>{label}<ArrowUpRight size={22}/></Link>
            ))}
          </nav>
        </div>
      </section>
      <DataGuide/>
      <Questions/>
    </div>
  )
}
