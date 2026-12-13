import {Link} from 'react-router-dom'
import './publication.css'

const pages={
  about:['About','The people behind Codeva','Meet the team building Codeva chat, Codic desktop and the developer tools that connect them.',['Team','Values','Timeline']],
  careers:['Careers','Build Codeva with us','Explore the open roles on our remote team and see what each role involves.',['Open positions']],
  contact:['Contact','Talk to the team','Send a question, share feedback or start a partnership conversation.',['Send a message']],
  affiliate:['Partners','Share Codeva with your audience','Explore how referral commissions work, compare tiers and apply to join the partner program.',['How it works','Referral tiers','FAQ']],
  blog:['Blog','Notes from Codeva','Explore articles on AI tools, software development and security. Search by title, topic or author.',[]]
}

export default function CompanyHeader({page}) {
  const [,title,description,jumps]=pages[page]
  return <header className="cv-mast cv-wrap">
    <nav aria-label="Company">{Object.entries(pages).map(([url,[label]])=>
      <Link key={url} to={'/'+url} aria-current={url===page?'page':undefined}>{label}</Link>)}</nav>
    <h1>{title}</h1>
    <p>{description}</p>
    {!!jumps.length && <div>{jumps.map((label,i)=><a key={label} href={'#topic-'+i}>{label}</a>)}</div>}
    <svg viewBox="-150 -150 300 300" aria-hidden="true" fill="none" stroke="currentColor">
      {Array.from({length:42},(_,i)=><ellipse key={i} rx="110" ry={30+Object.keys(pages).indexOf(page)*8} cx="24" transform={'rotate('+i*360/42+')'} strokeOpacity={.2+i/70}/>)}
    </svg>
  </header>
}
