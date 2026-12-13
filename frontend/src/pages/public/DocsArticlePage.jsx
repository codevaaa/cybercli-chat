import { useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Copy } from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import { collections } from './DocsPage'

function Example({text}) {
  const [status, setStatus] = useState('Copy')
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('Copied')
    } catch { setStatus('Select the text to copy') }
  }
  return <div className="gd-example"><button onClick={copy} aria-live="polite"><Copy size={15}/>{status}</button><pre>{text}</pre></div>
}

export default function DocsArticlePage() {
  const {slug} = useParams()
  if (slug==='vs-code-extension') return <Navigate replace to="/docs/vscode-extension"/>
  const group = collections.find(g=>g.articles.some(a=>a.slug===slug))
  if (!group) return <div className="gd">
    <h1>Guide unavailable</h1><p>This link may be outdated. Search the current documentation by topic.</p>
    <Link className="gd-link" to="/docs">Browse guides <ArrowUpRight size={16}/></Link>
  </div>
  const article = group.articles.find(a=>a.slug===slug)
  return <div className="gd gd-layout" key={slug}>
    <SEOHead title={article.title+' · Codeva guides'} description={article.intro} path={'/docs/'+slug}/>
    <nav aria-label="Guide navigation"><Link className="gd-link" to="/docs"><ArrowLeft size={16}/> All guides</Link>
      <small>{group.title}</small>
      {group.articles.map(a=><Link key={a.slug} aria-current={slug===a.slug?'page':undefined} to={'/docs/'+a.slug}>{a.title}</Link>)}
    </nav>
    <article><small>{group.title} / {article.steps.length} steps</small>
      <h1>{article.title}</h1><p>{article.intro}</p>
      {article.steps.map(([heading,description],i)=><section key={heading}>
        <h2><small>0{i+1}</small>{heading}</h2><p>{description}</p>
      </section>)}
      {article.example && <Example text={article.example}/>}
      <Link className="gd-link" to={article.href}>{article.action}<ArrowUpRight size={17}/></Link>
    </article>
  </div>
}
