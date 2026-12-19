import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, AudioLines, Check, CircleHelp, Clipboard, FileText,
  FolderOpen, Globe2, ListChecks, Plus, ScanSearch, Workflow,
} from 'lucide-react'
import HomeMicrophone from './HomeMicrophone'

export function VoicePreview() {
  return (
    <section className="desk-voice" aria-labelledby="desk-voice-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><AudioLines aria-hidden size={17}/> Voice chat</span>
          <h2 id="desk-voice-title">Think <em>out loud.</em></h2>
          <p>Rehearse a presentation with Codeva. Ask it to play a curious audience member, listen to its questions and practice your answers.</p>
          <div className="desk-actions">
            <Link className="desk-button" to="/voice-chat">Open voice chat <AudioLines aria-hidden size={18}/></Link>
            <Link to="/docs/setting-up-voice-chat">Set up your mic <ArrowUpRight aria-hidden size={16}/></Link>
          </div>
        </div>
        <HomeMicrophone/>
      </div>
    </section>
  )
}

const projects = [
  ['Launch', 'Product launch', 'Start with the audience. Flag any launch decisions that still need an owner.', 'Draft a launch email', 'Check the rollout plan'],
  ['Research', 'Research desk', 'Cite the material I share. Separate what the authors found from your own conclusions.', 'Compare the studies', 'List open questions'],
  ['Engineering', 'Engineering notebook', 'Explain tradeoffs and include a way to test each proposed change.', 'Review a design', 'Plan a migration'],
]

export function ProjectPreview() {
  const [index, setIndex] = useState(0)
  const [, title, instructions, first, second] = projects[index]
  return (
    <section className="desk-project" aria-labelledby="desk-project-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><FolderOpen aria-hidden size={17}/> Projects</span>
          <h2 id="desk-project-title">Give every chat<br/><em>the same brief.</em></h2>
          <p>Set instructions once for a project. Each new conversation in that project starts with the same audience, goals and preferences.</p>
          <Link className="desk-text-link" to="/projects">Open projects <ArrowUpRight aria-hidden size={17}/></Link>
        </div>
        <div className="desk-folder">
          <div role="group" aria-label="Project examples">
            {projects.map(([name], i) => (
              <button key={name} type="button" aria-pressed={index === i} onClick={() => setIndex(i)}>{name}</button>
            ))}
          </div>
          <div className="desk-sleeve" aria-live="polite" aria-atomic="true">
            <div className="desk-sheet">
              <div key={title} className="desk-story">
                <h3>{title}</h3>
                <span className="desk-label">Project instructions</span>
                <p>{instructions}</p>
                {[first, second].map(chat => <div className="desk-thread" key={chat}><FileText aria-hidden size={16}/>{chat}</div>)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const edits = [
  ['Shorten', 'Please send the agenda by Friday.'],
  ['Make warmer', 'Could you send the agenda by Friday? Thanks for helping us prepare!'],
  ['Explain', 'The writer needs the agenda by Friday so everyone can prepare for the meeting.'],
]

export function BrowserPreview() {
  const [edit, setEdit] = useState(0)
  return (
    <section className="desk-paper desk-browser" aria-labelledby="desk-browser-title">
      <div className="cv-wrap desk-split">
        <div>
          <span className="desk-label"><Globe2 aria-hidden size={17}/> Codic for Chrome</span>
          <h2 id="desk-browser-title">A second opinion<br/><em>in the margin.</em></h2>
          <p>Highlight a passage on the page you’re reading. Ask for an explanation or try a different tone in your own draft before you make an edit.</p>
          <Link className="desk-text-link" to="/chrome-extension">Get the extension <ArrowUpRight aria-hidden size={17}/></Link>
        </div>
        <div className="desk-window">
          <div className="desk-label"><span aria-hidden="true"/> Sample draft</div>
          <div className="desk-page">
            <p><mark>In order to give everyone time to prepare for the meeting, please make sure to send the agenda by Friday.</mark></p>
            <div className="desk-choices" role="group" aria-label="Try a browser action">
              {edits.map(([name], i) => (
                <button type="button" key={name} aria-pressed={edit === i} onClick={() => setEdit(i)}>{name}</button>
              ))}
            </div>
            <div aria-live="polite">
              <p key={edit} className="desk-story">{edits[edit][1]}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

const templates = [
  [ListChecks, 'Meeting follow-up', 'Read [meeting notes]. List decisions, then group next steps by owner. Flag any tasks without a deadline.'],
  [ScanSearch, 'Source check', 'Compare [two articles]. Quote the evidence for each point of disagreement and list what’s still unknown.'],
  [FileText, 'Weekly update', 'Turn [notes] into a short team update. Start with what shipped, then list blockers and decisions we need this week.'],
]

function Template({ icon: Icon, name, prompt }) {
  const [status, setStatus] = useState('')
  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt)
      setStatus('Copied')
    } catch {
      setStatus('Select the prompt above to copy it manually.')
    }
  }
  return (
    <li>
      <Icon size={27} aria-hidden/>
      <h3>{name}</h3>
      <p>{prompt}</p>
      <div className="desk-copy">
        <button type="button" onClick={copyPrompt} aria-label={'Copy prompt for ' + name}>
          {status === 'Copied' ? <Check aria-hidden size={16}/> : <Clipboard aria-hidden size={16}/>}
          Copy prompt
        </button>
        <span role="status">{status}</span>
      </div>
    </li>
  )
}

export function WorkflowTemplates() {
  return (
    <section className="desk-workflows" aria-labelledby="desk-workflows-title">
      <div className="cv-wrap">
        <span className="desk-label"><Workflow aria-hidden size={17}/> Workflows</span>
        <h2 id="desk-workflows-title">A prompt worth <em>keeping.</em></h2>
        <p>Copy a template into a new workflow. When you run it, replace the words in brackets with your material.</p>
        <ul>
          {templates.map(([Icon, name, prompt]) => <Template key={name} icon={Icon} name={name} prompt={prompt}/>)}
        </ul>
        <Link className="desk-text-link" to="/workflows">Open workflows <ArrowUpRight aria-hidden size={17}/></Link>
      </div>
    </section>
  )
}

const questions = [
  ['Which model should I start with?', 'Try the default model on a task you know well. Repeat the same prompt in a fresh chat with a second model and compare the replies for accuracy, tone and speed.', 'Choosing a model', '/docs/choosing-your-first-model'],
  ['Can I try a new direction without losing a draft?', 'Open the actions on the last message you want to keep. Choose “Branch from here” and give the new conversation different instructions. Your original thread stays available.', 'Branching guide', '/docs/conversation-branching'],
  ['Can I set a preferred writing style?', 'In Settings, open General and add custom instructions. Include an example of the tone and format you want, then try a new chat.', 'Custom instructions', '/docs/custom-personas-system-prompts'],
  ['Where can I review data practices?', 'Read the privacy policy for details on what Codeva collects, how it uses information and how to reach the team with a request.', 'Privacy policy', '/privacy-policy'],
]

export function Questions() {
  return (
    <section className="cv-wrap desk-split desk-faq" aria-labelledby="desk-faq-title">
      <div>
        <span className="desk-label"><CircleHelp aria-hidden size={17}/> Getting started</span>
        <h2 id="desk-faq-title">Common<br/><em>questions.</em></h2>
        <Link className="desk-text-link" to="/help">Visit the help center <ArrowUpRight aria-hidden size={17}/></Link>
      </div>
      <div>
        {questions.map(([question, answer, label, to]) => (
          <details key={to}>
            <summary>{question}<Plus aria-hidden size={21}/></summary>
            <p>{answer}</p>
            <Link className="desk-text-link" to={to}>{label} <ArrowUpRight aria-hidden size={16}/></Link>
          </details>
        ))}
      </div>
    </section>
  )
}
