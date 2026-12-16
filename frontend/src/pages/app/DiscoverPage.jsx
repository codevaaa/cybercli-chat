import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, Code2, Layers, Search, X } from 'lucide-react'
import WorkspaceBar from './WorkspaceBar'
import './directory.css'
import './discover.css'

const categories = {
  code: { label: 'Development', icon: Code2 },
  writing: { label: 'Writing', icon: BookOpen },
  analysis: { label: 'Research', icon: Layers },
}

const prompts = [
  {
    category: 'code',
    title: 'Zod Validator Generator',
    description: 'Turn a sample JSON object into a typed schema with useful validation errors.',
    prompt: 'Generate a Zod schema based on the following JSON object. Include field descriptions, nested validations, and custom error messages. Flag assumptions about optional fields.\n\n[Paste JSON here]',
  },
  {
    category: 'writing',
    title: 'SEO blog outline',
    description: 'Map a topic to search intent, headings and a short meta description.',
    prompt: 'Outline a blog post on [topic] for [audience]. Start with the question the reader wants answered. Suggest a title, a short meta description, headings and relevant search terms. Explain what each section should cover.',
  },
  {
    category: 'analysis',
    title: 'Competitive feature audit',
    description: 'Compare features across three products and trace the gaps to your sources.',
    prompt: 'Compare [our product] with [three competitors] in a feature matrix. Cite the supplied material for each claim, mark missing evidence as unknown, and explain which gaps matter most to [audience].\n\n[Paste product notes here]',
  },
  {
    category: 'code',
    title: 'Dockerfile review',
    description: 'Check a container setup for unnecessary dependencies and permissions.',
    prompt: 'Review this Dockerfile. Recommend smaller base images, non-root permissions and multi-stage builds where appropriate. Explain each change and suggest a smoke test.\n\n[Paste Dockerfile here]',
  },
  {
    category: 'writing',
    title: 'JSDoc annotator',
    description: 'Document the parameters, return values and errors of JavaScript functions.',
    prompt: 'Add JSDoc to these JavaScript functions. Describe parameter types, return values and exceptions. Keep the implementation unchanged and call out any types you cannot infer.\n\n[Paste functions here]',
  },
  {
    category: 'analysis',
    title: 'Interview synthesis',
    description: 'Find recurring themes in notes and separate evidence from interpretation.',
    prompt: 'Group these anonymized interview notes into themes. For each, include a supporting quote and any conflicting evidence. Distinguish observations from interpretations and suggest a follow-up question.\n\n[Paste anonymized notes here]',
  },
]

export default function DiscoverPage() {
  const [category, setCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [preview, setPreview] = useState(null)
  const dialog = useRef(null)
  const results = prompts.filter(item =>
    (category === 'all' || item.category === category) &&
    [item.title, item.description, item.prompt, categories[item.category].label]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase())
  )

  return (
    <main className="cv-directory cv-discover">
      <WorkspaceBar/>
      <section>
        <div className="cv-prompt-hero">
          <small>Workspace / Discover</small>
          <h1>Prompt collection</h1>
          <p>Preview a template, then make it yours in chat.</p>
          <div className="cv-prompt-fan" aria-hidden="true">
            <i><Layers /></i><i><BookOpen /></i><i><Code2 /></i>
          </div>
        </div>
        <div className="cv-tools">
          <label>
            <Search size={18} />
            <input type="search" aria-label="Search prompts" placeholder="Search prompts" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <div role="group" aria-label="Prompt category">
            {['all', ...Object.keys(categories)].map(key => (
              <button key={key} onClick={() => setCategory(key)} aria-pressed={category === key}>
                {categories[key]?.label ?? 'All'}
              </button>
            ))}
          </div>
        </div>
        <p className="cv-prompt-count" role="status">{results.length} {results.length === 1 ? 'prompt' : 'prompts'}</p>
        <div className="cv-prompt-grid">
          {results.map(item => {
            const { icon: Icon, label } = categories[item.category]
            return (
              <button key={item.title} aria-label={'Preview ' + item.title} onClick={() => {
                setPreview(item)
                dialog.current.showModal()
              }}>
                <small><Icon size={17} /> {label}</small>
                <strong>{item.title}</strong>
                <span>{item.description}</span>
                <b>Preview <ArrowUpRight size={16} /></b>
              </button>
            )
          })}
        </div>
        {!results.length && (
          <p>No prompts match your filters. <button onClick={() => { setSearch(''); setCategory('all') }}>Clear filters</button></p>
        )}
        <dialog ref={dialog} aria-labelledby="cv-prompt-title" onClose={() => setPreview(null)}>
          <button aria-label="Close preview" onClick={() => dialog.current.close()}><X size={19} /></button>
          <small>Prompt preview</small>
          <h2 id="cv-prompt-title">{preview?.title}</h2>
          <p>{preview?.prompt}</p>
          <small>You can edit the draft before sending.</small>
          {preview && <Link className="cv-save-prompt" to="/workflows" state={{workflowDraft:{name:preview.title,prompt:preview.prompt}}}>Create workflow <Layers size={16}/></Link>}
          {preview && <Link to={'/chat?prompt=' + encodeURIComponent(preview.prompt)}>Use in chat <ArrowUpRight size={17} /></Link>}
        </dialog>
      </section>
    </main>
  )
}
