import GuideDirectory from './GuideDirectory'
import { useEffect, useState } from 'react'
import { ArrowUp, Printer, Search } from 'lucide-react'
import './publication.css'

function inline(text) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part,i)=>part.startsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:part)
}

export default function Publication({ title, category, updated, sections, children, note }) {
  const [active,setActive]=useState(sections[0].id)
  const [query,setQuery]=useState('')
  const matches=sections.filter(s=>(s.title+' '+s.content).toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(()=>{
    const nodes=sections.map(s=>document.getElementById(s.id))
    function track(){
      const current=nodes.findLast(node=>node?.getBoundingClientRect().top<=140)
      setActive(current?.id || sections[0].id)
    }
    track()
    const target=nodes.find(node=>node?.id===location.hash.slice(1))
    target?.scrollIntoView()
    window.addEventListener('scroll',track,{passive:true})
    return ()=>window.removeEventListener('scroll',track)
  },[sections])
  return <article className="cv-paper cv-wrap" id="document-top">
    <header>
      <span>{category}</span>
      <h1>{title}</h1>
      <div><span>{updated}</span><span>{sections.length} sections</span>
        <button onClick={()=>window.print()}><Printer size={16}/> Print or save PDF</button>
      </div>
    </header>
    <GuideDirectory title={title} sections={sections}/>
    <div className="cv-paper-grid">
      <aside>
        <label><Search size={16}/><input type="search" aria-label="Search document sections" placeholder="Find a section" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <nav aria-label="Document sections" data-lenis-prevent="">
          {matches.map(s=><a key={s.id} aria-current={active===s.id?'location':undefined} href={'#'+s.id}>{s.title}</a>)}
          {!matches.length && <p role="status">No matching sections.</p>}
        </nav>
      </aside>
      <div className="cv-paper-copy">
        <p>{children}</p>
        {sections.map(s=><section key={s.id} id={s.id}>
          <h2><a href={'#'+s.id}>{s.title}</a></h2>
          {s.content.split('\n\n').map((block,i)=>block.startsWith('• ')
            ? <ul key={i}>{block.split('\n').map((line,k)=><li key={k}>{inline(line.replace(/^• /,''))}</li>)}</ul>
            : <p key={i}>{inline(block)}</p>)}
        </section>)}
        <footer>{note}<a href="#document-top">Back to top <ArrowUp size={15}/></a></footer>
      </div>
    </div>
  </article>
}
