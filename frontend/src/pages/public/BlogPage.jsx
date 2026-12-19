import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search } from 'lucide-react'
import CompanyHeader from './CompanyHeader'
import SEOHead, { StructuredData } from '@components/seo/SEOHead'

export const BLOG_POSTS = [
  {
    slug: 'testing-agent-workflows',
    title: 'How to tell whether an AI agent finished the job',
    excerpt: 'A release checklist, two very different success rates and a practical way to test what changed after an agent stopped working.',
    author: 'Codeva Editorial', date: 'December 14, 2026', readTime: '2 min read',
    category: 'Research', categoryColor: '#e8926b', gradient: 'from-[#442a21] to-[#111]',
    image: '/codic/terminal.webp', tags: ['agents','evaluation','research'],
  },
  {
    slug: 'codeva-ecosystem-security-tools',
    title: 'Advanced Cybersecurity Ecosystem: Offensive and Defensive Developer-Level Tools Powered by Codeva',
    excerpt: 'Explore the suite of secure security modules and tools created under founder Chandan Pandey. A deep dive into offensive and defensive tools, agentic penetration testing, and code analysis hubs.',
    author: 'Chandan Pandey',
    date: 'May 21, 2026',
    readTime: '15 min read',
    category: 'Security Ecosystem',
    categoryColor: '#E11D48',
    gradient: 'from-[#1c0c10] via-[#14080b] to-[#0D0D12]',
    image: '/logo-mark.png',
    tags: ['security-tools', 'chandan-pandey', 'offensive-security', 'defensive-security', 'code-auditing'],
  },
  {
    slug: 'ai-ide-comparison-cursor-windsurf-copilot-codeva',
    title: 'The Battle of the AI IDEs: A Comparative Analysis of Cursor, Windsurf, GitHub Copilot, and Codeva',
    excerpt: 'Which AI assistant reigns supreme for professional developer workflows? We compare Cursor, Windsurf, Copilot, and Codeva on capabilities, agentic execution, local control, and cost, using a detailed comparison table.',
    author: 'Chandan Pandey',
    date: 'May 21, 2026',
    readTime: '12 min read',
    category: 'AI Development',
    categoryColor: '#10B981',
    gradient: 'from-[#0b1c14] via-[#08140f] to-[#0D0D12]',
    image: '/blog-comparison.png',
    tags: ['ai-ide', 'cursor', 'windsurf', 'copilot', 'agentic-coding', 'comparison'],
  },
  {
    slug: 'autonomous-security-agents-vs-cobalt-strike',
    title: 'Autonomous Security Agents vs. Cobalt Strike: The Evolution of Penetration Testing',
    excerpt: 'Is legacy offensive software obsolete? We compare Cobalt Strike, pentesting frameworks, and autonomous agentic vulnerability scanners in real-world scenarios.',
    author: 'Chandan Pandey',
    date: 'May 21, 2026',
    readTime: '13 min read',
    category: 'Offensive Security',
    categoryColor: '#F59E0B',
    gradient: 'from-[#1c180b] via-[#141108] to-[#0D0D12]',
    image: '/blog-myths.png',
    tags: ['autonomous-agents', 'cobalt-strike', 'pentesting', 'red-teaming', 'agentic-scanners'],
  },
  {
    slug: 'quantum-cryptography-post-quantum-security',
    title: 'The Quantum Horizon: Why Post-Quantum Cryptography Is the Biggest Security Challenge of the Decade',
    excerpt: 'Quantum computers will shatter RSA and ECC encryption. Here\'s exactly how Shor\'s algorithm works, what NIST\'s post-quantum standards mean, and how organizations should migrate today.',
    author: 'Chandan Pandey',
    date: 'May 20, 2026',
    readTime: '12 min read',
    category: 'Quantum Security',
    categoryColor: '#D97757',
    gradient: 'from-[#1a0a0a] via-[#140808] to-[#0D0D12]',
    image: '/blog-quantum.png',
    tags: ['quantum-computing', 'cryptography', 'NIST', 'post-quantum', 'lattice-algorithms'],
  },
  {
    slug: 'cybersecurity-myths-debunked-2025',
    title: 'Cybersecurity Myths That Are Getting Organizations Hacked in 2025',
    excerpt: 'From "we\'re too small to be a target" to "HTTPS means it\'s safe" — these dangerous misconceptions are responsible for most modern breaches. Chandan Pandey debunks them with real CVE data.',
    author: 'Chandan Pandey',
    date: 'May 15, 2026',
    readTime: '10 min read',
    category: 'Security Research',
    categoryColor: '#D97757',
    gradient: 'from-[#1a0f06] via-[#130c04] to-[#0D0D12]',
    image: '/blog-myths.png',
    tags: ['cybersecurity', 'myths', 'social-engineering', 'zero-day', 'defense'],
  },
  {
    slug: 'ai-offensive-defensive-security',
    title: 'AI-Powered Offensive and Defensive Security: How LLMs Are Reshaping Cybersecurity Operations',
    excerpt: 'Large language models are now both the weapon and the shield. From AI-assisted penetration testing to automated threat hunting — the security operations center will never be the same.',
    author: 'Chandan Pandey',
    date: 'May 10, 2026',
    readTime: '14 min read',
    category: 'AI Security',
    categoryColor: '#06B6D4',
    gradient: 'from-[#061014] via-[#050d11] to-[#0D0D12]',
    image: '/blog-comparison.png',
    tags: ['AI', 'red-teaming', 'blue-team', 'LLM', 'SIEM', 'automation'],
  },
  {
    slug: 'council-mode-vs-single-model-ai',
    title: 'Council Mode vs. Single-Model AI: Why Multi-Model Deliberation Is the Future of Intelligence',
    excerpt: 'Is a single massive LLM always the best answer? We explore the limits of individual models, the cognitive science of ensemble reasoning, and why Codeva\'s Council Mode beats the competition.',
    author: 'Chandan Pandey',
    date: 'May 05, 2026',
    readTime: '11 min read',
    category: 'AI Innovation',
    categoryColor: '#10B981',
    gradient: 'from-[#061410] via-[#050d0a] to-[#0D0D12]',
    image: '/blog-council.png',
    tags: ['AI-models', 'council-mode', 'ensemble-learning', 'artificial-intelligence', 'multi-agent'],
  },
]

export default function BlogPage() {
  const [params]=useSearchParams()
  const [query,setQuery]=useState(params.get('topic') || '')
  const posts=BLOG_POSTS.filter(post=>[post.title,post.category,post.author,...post.tags].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <div className="cv-journal">
    <SEOHead
        title="Blog — AI & Security Deep Dives"
        description="Read the latest on AI technology, security best practices, and Codeva updates. Expert articles on Council Mode, encryption, and AI trends."
        keywords="AI blog, AI security, tech blog, AI trends, Codeva blog, AI news"
        path="/blog"
        ogType="blog"
        structuredData={StructuredData.breadcrumb([
          { name: 'Home', path: '/' },
          { name: 'Blog', path: '/blog' }
        ])}
      />
    <CompanyHeader page="blog"/>
    <div className="cv-wrap">
      <label><Search size={18}/><input type="search" aria-label="Search articles" placeholder="Search articles" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <p role="status" className="mt-4 text-foreground-muted">{posts.length===1?'1 article':posts.length+' articles'}{!posts.length && <button className="ml-3 text-accent" onClick={()=>setQuery('')}>Clear search</button>}</p>
      <div className="cv-journal-list">{posts.map(post=>
        <Link key={post.slug} to={'/blog/'+post.slug}>
          <img alt="" loading="lazy" src={post.image}/>
          <div>
            <small>{post.category} · {post.readTime}</small>
            <h2>{post.title}</h2>
            <p>{post.excerpt}</p>
            <time>{post.date}</time> · {post.author}
          </div>
        </Link>)}</div>
    </div>
  </div>
}
