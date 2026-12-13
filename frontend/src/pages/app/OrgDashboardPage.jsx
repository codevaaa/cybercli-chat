import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Check, Pencil, RefreshCw, Search, Users } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@stores/authStore.js'
import { CodevaWordmark } from '../../components/ui/CodevaLogo'
import api from '../../lib/api'
import './directory.css'
import './organization.css'

const canJoin = team => ['active','trialing'].includes(team.status)
const seatTypes = ['standard','premium']
const seatLabel = type => type==='premium'?'Premium':'Standard'

function TeamArt() {
  return <div aria-hidden="true" className="team-orbit">
    <i/><i/><i/><b><Users size={28}/></b>
  </div>
}

function SeatMeter({tier, total, used}) {
  return <div className="team-meter">
    <div><strong>{seatLabel(tier)}</strong><small>{used} of {total} reserved</small></div>
    <progress aria-label={seatLabel(tier)+' seat usage'} value={Math.min(used,total)} max={total||1}/>
    <p>{Math.max(0,total-used)} available</p>
  </div>
}

function TeamPanel({data, perform, pending}) {
  const {organization:team, members, seats, my_role:role} = data
  const [search,setSearch] = useState('')
  const [filter,setFilter] = useState('all')
  const [rename,setRename] = useState(false)
  const [invite,setInvite] = useState(false)
  const [removing,confirm] = useState(null)
  const admin = role==='owner' || role==='admin'
  const available = seatTypes.filter(t=>seats[t]<team['seats_'+t])
  const rows = members.filter(person=>
    (filter==='all'||person.status===filter) &&
    [person.full_name,person.email,person.role,person.seat_type].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const base='/orgs/'+team._id
  function submitName(event) {
    event.preventDefault()
    const name = new FormData(event.currentTarget).get('name').trim()
    if (name) perform({method:'put',url:base,data:{name},notice:'Organization renamed.'}, {onSuccess:()=>setRename(false)})
  }
  function submitInvite(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    perform({method:'post',url:base+'/members/invite',data:fields,notice:'Invitation saved. Your teammate can respond in Organizations.'},{
      onSuccess:()=>{setInvite(false);setSearch('');setFilter('all')}
    })
  }
  return <>
    <div className="team-heading">
      <small>{team.plan} plan · {team.status} · {role}</small>
      {rename ? <form onSubmit={submitName}>
        <input aria-label="Organization name" name="name" autoFocus required pattern=".*\S.*" maxLength={100} defaultValue={team.name}/>
        <button className="team-primary" disabled={pending}>Save name</button>
        <button type="button" onClick={()=>setRename(false)}>Cancel</button>
      </form> :
      <div className="team-name">
        <h1>{team.name}</h1>
        {admin && <button aria-label="Rename organization" onClick={()=>setRename(true)}><Pencil size={17}/></button>}
      </div>}
    </div>
    <div className="team-overview">
      <div className="team-size">
        <TeamArt/>
        <div><strong>{members.filter(m=>m.status==='active').length}</strong><p>Active members</p></div>
      </div>
      {seatTypes.map(t=><SeatMeter key={t} tier={t} total={team['seats_'+t]} used={seats[t]}/>)}
    </div>
    <div className="team-row team-section">
      <div><h2>People</h2><p>Pending invitations reserve a seat until accepted, declined or canceled.</p></div>
      {admin && <button className="team-primary" disabled={pending || !canJoin(team) || !available.length}
        aria-expanded={invite} onClick={()=>setInvite(!invite)}>{invite?'Close invitation':'Invite member'}</button>}
    </div>
    {admin && !canJoin(team) && <p>Invitations are paused while the plan is inactive.</p>}
    {admin && !available.length && <p>All seats are reserved.</p>}
    {admin && invite && canJoin(team) && available.length>0 &&
      <form className="team-invite" onSubmit={submitInvite}>
        <p>Invite an existing Codeva account. This appears in the app. No email is sent.</p>
        <input name="email" aria-label="Member email" type="email" required maxLength={254} placeholder="Teammate’s email"/>
        <select name="role" aria-label="Invitation role">
          <option value="member">Member</option>
          {role==='owner' && <option value="admin">Admin</option>}
        </select>
        <select name="seat_type" aria-label="Seat type">
          {available.map(t=><option key={t} value={t}>{seatLabel(t)}</option>)}
        </select>
        <button className="team-primary" disabled={pending}>Create invitation</button>
      </form>}
    <div className="cv-tools">
      <label><Search size={17}/><input type="search" aria-label="Search members" value={search} placeholder="Search by name, email or role" onChange={e=>setSearch(e.target.value)}/></label>
      {admin && <select aria-label="Membership status" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="all">All statuses</option><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option>
      </select>}
    </div>
    {!rows.length && <p>No people match your filters. <button onClick={()=>{setSearch('');setFilter('all')}}>Clear filters</button></p>}
    <ul className="team-members">
      {rows.map(m=>{
        const url=base+'/members/'+m.id
        const name=m.full_name || m.email || 'Former member'
        const action=m.status==='pending'?'Cancel invitation':'Remove'
        const permitted=admin && m.role!=='owner' && (role==='owner'||m.role==='member')
        return <li key={m.id}>
          <div className="team-person">
            <b aria-hidden="true">{Array.from(name)[0].toUpperCase()}</b>
            <div><strong>{name}{m.id===data.membership_id?' (you)':''}</strong>{m.full_name && <p>{m.email}</p>}</div>
          </div>
          <div className="team-tier">{seatLabel(m.seat_type)} · {m.status}</div>
          {permitted && role==='owner' && m.status==='active' ?
            <select aria-label={'Role for '+name} value={m.role} disabled={pending} onChange={e=>{
              const next=e.target.value
              if(window.confirm('Change '+name+' to '+next+'?')) perform({method:'patch',url,data:{role:next},notice:'Role updated.'})
            }}><option value="member">Member</option><option value="admin">Admin</option></select> :
            <div className="team-role">{m.role}</div>}
          {permitted && (removing===m.id ?
            <div className="team-confirm"><button disabled={pending} onClick={()=>perform({method:'delete',url,notice:m.status==='pending'?'Invitation canceled.':'Member removed.'},{onSuccess:()=>confirm(null)})}>Confirm</button>
              <button onClick={()=>confirm(null)}>Keep</button></div> :
            <button className="team-remove" disabled={pending} aria-label={action+' '+name} onClick={()=>confirm(m.id)}>{action}</button>)}
        </li>
      })}
    </ul>
    {role==='owner' && <Link to="/settings/billing" className="team-billing">Billing settings <ArrowUpRight size={16}/></Link>}
  </>
}

export default function OrgDashboardPage() {
  const account=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const [selection,select]=useState('')
  const [notice,announce]=useState('')
  const key=['teams',account]
  const list=useQuery({
    queryKey:key,enabled:!!account,retry:1,
    queryFn:async ({signal})=>{
      const {data}=await api.get('/orgs',{signal})
      if (!Array.isArray(data?.organizations)) throw new Error('Missing organization list')
      return data
    }
  })
  const teams=list.data?.organizations || []
  const invitations=list.data?.invitations || []
  const active=teams.find(team=>team._id===selection) || teams[0]
  const details=useQuery({
    queryKey:[...key,active?._id],enabled:!!active,retry:1,
    queryFn:async ({signal})=>{
      const {data}=await api.get('/orgs/'+active._id,{signal})
      if (!data?.organization || !Array.isArray(data.members) || !data.seats) throw new Error('Incomplete organization')
      return data
    }
  })
  const refresh=()=>cache.invalidateQueries({queryKey:key})
  const update=useMutation({
    mutationFn:async ({method,url,data})=>api.request({method,url,data}),
    onMutate:()=>announce(''),
    onSuccess:async (_,action)=>{
      if(action.select)select(action.select)
      await refresh()
      announce(action.notice)
    },
    onError:()=>refresh()
  })
  const busy=update.isPending
  return <main className="cv-directory cv-team">
    <header><Link to="/chat"><CodevaWordmark size={31}/></Link><Link to="/chat"><ArrowLeft size={16}/>Back to chat</Link></header>
    <section>
      <div className="team-row">
        <small>Workspace / Organizations</small>
        <div className="team-row">
          {teams.length>1 && <select aria-label="Switch organization" value={active._id} disabled={busy}
            onChange={e=>{select(e.target.value);announce('');update.reset()}}>
            {teams.map(team=><option key={team._id} value={team._id}>{team.name}</option>)}
          </select>}
          <button aria-label="Refresh organizations" disabled={busy || list.isFetching || details.isFetching}
            onClick={()=>{announce('');update.reset();refresh()}}><RefreshCw size={17}/></button>
        </div>
      </div>
      {invitations.map(item=><article className="team-request team-row" key={item.membership_id}>
        <div><h2>Join {item.name}</h2><p>{seatLabel(item.my_seat_type)} seat · {item.my_role}</p></div>
        <div className="team-row">
          {['accept','decline'].map(action=><button key={action} className={action==='accept'?'team-primary':''}
            disabled={busy || (action==='accept'&&!canJoin(item))}
            onClick={()=>update.mutate({method:'post',url:'/orgs/'+item._id+'/invitations/'+item.membership_id,
              data:{action},select:action==='accept'?item._id:null,notice:action==='accept'?'Joined '+item.name+'.':'Invitation declined.'})}>
            {action==='accept'?'Accept':'Decline'}</button>)}
        </div>
      </article>)}
      {update.isError && <p role="alert">{typeof update.error.response?.data?.error==='string'?update.error.response.data.error:'Could not save. Please try again.'}</p>}
      {notice && <p role="status"><Check size={17}/>{notice}</p>}
      {list.isError || (active && details.isError) ? <p role="alert">Could not load your team. <button onClick={refresh}>Retry</button></p> :
       list.isLoading || (active && details.isLoading) ? <p role="status">Loading organizations…</p> :
       active && details.data ? <TeamPanel key={active._id} data={details.data} pending={busy} perform={update.mutate}/> :
       !invitations.length && <div className="team-empty">
         <TeamArt/><h1>Organizations</h1>
         <p>Ask a team owner to invite your Codeva account. Your invitations will appear here.</p>
         <Link className="team-primary" to="/upgrade">Explore team plans <ArrowUpRight size={16}/></Link>
       </div>}
    </section>
  </main>
}
