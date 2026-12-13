import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, AudioLines, BookOpen, Boxes, Code2, GitBranch, Globe, Layers, MessagesSquare, Pin, SlidersHorizontal, Users } from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import './explore.css'

const features = [
  ['Chat', MessagesSquare, 'Chat', 'Turn a rough idea into a draft, then refine it with follow-up questions.', '/docs/quick-start-guide'],
  ['Chat', AudioLines, 'Voice chat', 'Talk through an idea with your microphone and hear the reply.', '/docs/setting-up-voice-chat'],
  ['Chat', GitBranch, 'Conversation branches', 'Try a different ending to a draft while keeping the original thread.', '/docs/conversation-branching'],
  ['Models', Users, 'Council Mode', 'Ask several models the same question and compare their reasoning.', '/council-mode'],
  ['Models', Layers, 'Model selection', 'Find a model for writing, research or code in the model catalog.', '/models'],
  ['Models', BookOpen, 'Research mode', 'Explore a topic in depth and check the sources behind an answer.', '/features/research-mode'],
  ['Workspace', Pin, 'Search and pins', 'Find a past conversation by a phrase and pin it for your next session.', '/docs/understanding-the-chat-interface'],
  ['Workspace', SlidersHorizontal, 'Custom instructions', 'Set a preferred tone and answer format for future conversations.', '/docs/custom-personas-system-prompts'],
  ['Workspace', Boxes, 'Custom agents', 'Give a specialist a role and instructions for a recurring task.', '/features/custom-agents'],
  ['Integrations', Globe, 'Browser extension', 'Select text on a web page and ask Codeva to rewrite it.', '/chrome-extension'],
  ['Integrations', Code2, 'Developer API', 'Add chat and streaming replies to your own application.', '/developers'],
]

function BranchExample() {
  const [choice, setChoice] = useState('Readers')
  const endings = {
    Readers: 'Join us for a book swap this Saturday. Bring a favorite and take home your next read.',
    Volunteers: 'Can you help with Saturday’s book swap? We need two people to sort books and welcome readers.',
  }
  return (
    <div className="cx-branch">
      <span className="cx-label"><GitBranch size={16} aria-hidden="true" /> Branch example</span>
      <h2>“Write an invitation to our book swap.”</h2>
      <div role="group" aria-label="Choose a sample audience">
        {Object.keys(endings).map(name => (
          <button key={name} aria-pressed={choice === name} onClick={() => setChoice(name)}>{name}</button>
        ))}
      </div>
      <p aria-live="polite">{endings[choice]}</p>
    </div>
  )
}

export default function FeaturesPage() {
  const [category, setCategory] = useState('All')
  const visible = features.filter(([group]) => category === 'All' || category === group)
  return (
    <div className="cx-explore">
      <SEOHead title="Explore Codeva features" path="/features" description="Explore voice, chat branches, Council Mode and developer tools in Codeva." />
      <div className="cv-wrap cx-hero">
        <div>
          <span className="cx-label">Codeva features</span>
          <h1>One idea.<br /><em>Two directions.</em></h1>
          <p>Branch a conversation to try a new approach. Switch audiences in this example to see how the same invitation can change.</p>
          <div className="cx-links">
            <Link to="/chat">Start a chat <ArrowRight size={17} /></Link>
            <Link to="/docs/conversation-branching">How to branch <ArrowUpRight size={17} /></Link>
          </div>
        </div>
        <BranchExample />
      </div>
      <section className="cx-directory">
        <div className="cv-wrap">
          <h2>Explore features</h2>
          <div role="group" aria-label="Filter features">
            {['All', ...new Set(features.map(([group]) => group))].map(name => (
              <button key={name} aria-pressed={name === category} onClick={() => setCategory(name)}>{name}</button>
            ))}
          </div>
          <span role="status" className="sr-only">{visible.length} features</span>
          {visible.map(([, Icon, title, detail, path]) => (
            <Link className="cx-entry" key={path} to={path}>
              <Icon aria-hidden="true" />
              <h3>{title}</h3>
              <p>{detail}</p>
              <ArrowUpRight aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
