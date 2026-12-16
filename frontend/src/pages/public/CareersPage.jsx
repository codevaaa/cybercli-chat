import {useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import api from '../../lib/api'
import {Atlas,Group,Paths} from './Atlas'

function Application({role}){
  const [state,setState]=useState('')
  async function submit(e){
    e.preventDefault()
    if(state==='sending')return
    const fields=Object.fromEntries(new FormData(e.currentTarget))
    setState('sending')
    try{
      const {data}=await api.post('/careers',{...fields,role:role.slug,consent:fields.consent==='on'})
      if(!data?.received)throw new Error()
      setState('received')
    }catch(error){setState(error.response?.data?.error||'Could not send your application. Please retry.')}
  }
  return <Group title={state==='received'?'Application received':'Your application'}>
    {state==='received'?<p role="status">We keep the first submission for this email and role. For corrections, <Link className="at-note" to="/contact">contact us</Link>.</p>:
    <form className="at-form" onSubmit={submit}>
      <label>Full name<input autoComplete="name" name="name" required maxLength={100}/></label>
      <label>Email<input type="email" autoComplete="email" name="email" required maxLength={254}/></label>
      <label>Portfolio or résumé link (optional)<input type="url" name="portfolio" pattern="https://.*" placeholder="https://" maxLength={512}/></label>
      <label>Describe a project and your contribution<textarea rows={6} name="note" minLength={30} maxLength={2000} required/></label>
      <p>Use 30–2,000 characters. Leave out confidential work and sensitive personal information. Only your first application per email and role is saved.</p>
      <label style={{display:'block'}}><input type="checkbox" name="consent" required/> I agree to Codeva storing my application and contacting me about recruitment. <Link className="at-note" to="/privacy-policy">Privacy policy</Link></label>
      <button disabled={state==='sending'}>{state==='sending'?'Submitting…':'Submit application'}</button>
      {state&&state!=='sending'&&<p role="alert">{state}</p>}
    </form>}
  </Group>
}
export default function CareersPage(){
  const {role,step}=useParams()
  const jobs=useQuery({queryKey:['careers'],queryFn:async({signal})=>(await api.get('/careers',{signal})).data.roles,retry:1})
  const selected=jobs.data?.find(r=>r.slug===role)
  const positions=jobs.data?.filter(r=>r.slug!=='general')||[]
  const apply=step==='apply'
  return <Atlas title={selected?.title||'Careers at Codeva'} category="Company / Careers" art="brain" path={role?'/careers/'+role:'/careers'}
    summary={selected?.description||'Explore the work behind Codeva, from the first words in a chat to the tools developers use in their editor.'}
    actions={role?[['All roles','/careers']]:[['Meet the team','/about']]}>
    {jobs.isPending?<p role="status">Loading roles…</p>:jobs.isError?<button onClick={()=>jobs.refetch()}>Listings unavailable · Retry</button>:
      !role?<><Group title="Open roles">
        {!positions.length&&<p>There are no published vacancies right now. You can still tell us about your work.</p>}
        {jobs.data.map(r=><Link className="at-row" key={r.slug} to={'/careers/'+r.slug}><strong>{r.title}</strong><span>{[r.type,r.location].filter(Boolean).join(' · ')||'Future opportunities'}</span><span className="at-note">View details ↗</span></Link>)}
      </Group><Group title="Get to know the work"><Paths items={[['Model routing','Explore the choices a developer makes before sending a request.','/models'],['Desktop tools','See how local repositories fit into Codic.','/codic'],['Research','Read about evaluating AI work.','/blog']]}/></Group></>:
      !selected||step&&!apply?<p role="alert">This page is unavailable. Check the current list of roles.</p>:
      apply?<Application key={role} role={selected}/>:<Group title={[selected.type,selected.location].filter(Boolean).join(' · ')||'Expressions of interest'}>
        <p>Pick one example of your work. Describe the problem, the decision you made and how you checked the result. You can include a public link.</p>
        <div className="at-actions"><Link to={'/careers/'+role+'/apply'}>Start application</Link></div>
      </Group>}
  </Atlas>
}
