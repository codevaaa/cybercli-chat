import { z } from 'zod'
import { isObjectIdOrHexString } from 'mongoose'
import Organization from '../models/Organization.js'
import Member from '../models/OrganizationMember.js'
import User from '../models/User.js'

const summaryFields = 'name slug plan status seats_standard seats_premium'
const manager = member => ['admin', 'owner'].includes(member.role)
const canJoin = org => ['active', 'trialing'].includes(org.status)
const role = z.enum(['admin', 'member'])
const invite = z.object({
  email: z.string().trim().email().max(254),
  role: role.default('member'),
  seat_type: z.enum(['standard', 'premium']).default('standard'),
}).strict()

function fail(res, status, error) {
  return res.status(status).json({ error })
}

export function validateId(req, res, next, id) {
  if (!isObjectIdOrHexString(id)) return fail(res, 400, 'Invalid identifier.')
  next()
}

export async function loadOrganization(req, res, next, orgId) {
  if (!isObjectIdOrHexString(orgId)) return fail(res, 400, 'Invalid organization.')
  try {
    const account = await User.findOne({supabase_id:req.user.id}).select('_id')
    if (!account) return fail(res, 404, 'Account not found.')
    const membership = await Member.findOne({org_id:orgId, user_id:account._id, status:{$in:['active','pending']}})
    if (!membership) return fail(res, 403, 'Organization unavailable.')
    const org = await Organization.findById(orgId).select(summaryFields)
    if (!org) return fail(res, 404, 'Organization not found.')
    req.team = {org, membership}
    next()
  } catch (err) { next(err) }
}

export async function getMyOrgs(req, res, next) {
  try {
    const account = await User.findOne({supabase_id:req.user.id}).select('_id')
    if (!account) return fail(res, 404, 'Account not found.')
    const rows = await Member.find({user_id:account._id, status:{$in:['active','pending']}})
      .sort({createdAt:-1}).populate('org_id', summaryFields)
    const organizations = []
    const invitations = []
    for (const row of rows) {
      if (!row.org_id) continue
      const org = row.org_id
      const details = {my_role:row.role, my_seat_type:row.seat_type, membership_id:row._id}
      if (row.status==='active') organizations.push({...org.toObject(), ...details})
      else invitations.push({_id:org._id, name:org.name, status:org.status, ...details})
    }
    res.json({organizations, invitations})
  } catch (err) { next(err) }
}

export async function getOrgDetails(req, res, next) {
  const {org, membership} = req.team
  if (membership.status!=='active') return fail(res,403,'Accept your invitation first.')
  try {
    const rows = await Member.find({org_id:org._id}).sort({createdAt:1}).populate('user_id','name email')
    const seats = {standard:0, premium:0}
    const members = []
    for (const row of rows) {
      seats[row.seat_type]++
      if (!manager(membership) && row.status!=='active') continue
      members.push({
        id:row._id, full_name:row.user_id?.name || '', email:row.user_id?.email || '',
        role:row.role, seat_type:row.seat_type, status:row.status, joined_at:row.createdAt,
      })
    }
    res.json({organization:org, seats, members, my_role:membership.role, membership_id:membership._id})
  } catch (err) { next(err) }
}

export async function updateOrgSettings(req, res, next) {
  const {org, membership} = req.team
  if (membership.status!=='active' || !manager(membership)) return fail(res,403,'Administrator access required.')
  const parsed = z.object({name:z.string().trim().min(1).max(100)}).strict().safeParse(req.body)
  if (!parsed.success) return fail(res,400,'Enter a name of up to 100 characters.')
  try {
    const updated = await Organization.findByIdAndUpdate(org._id, {$set:parsed.data}, {returnDocument:'after',runValidators:true}).select(summaryFields)
    res.json({organization:updated})
  } catch (err) { next(err) }
}

export async function inviteMember(req, res, next) {
  const {org, membership} = req.team
  if (membership.status!=='active' || !manager(membership)) return fail(res,403,'Administrator access required.')
  const parsed = invite.safeParse(req.body)
  if (!parsed.success) return fail(res,400,'Check the invitation details.')
  const {email, seat_type, role} = parsed.data
  if (role==='admin' && membership.role!=='owner') return fail(res,403,'Only owners can invite admins.')
  if (!canJoin(org)) return fail(res,409,'The organization plan is inactive.')
  try {
    const targets = await User.find({email, status:'active'}).collation({locale:'en',strength:2}).select('_id').limit(2)
    if (targets.length!==1) return fail(res,404,'Use the email of an existing Codeva account.')
    const user_id = targets[0]._id
    const org_id = org._id
    const capacity = org['seats_'+seat_type]
    if (await Member.exists({org_id,user_id})) return fail(res,409,'This account is already a member or has an invitation.')
    // Pending invitations reserve seats. Unnumbered existing members count towards capacity.
    // The unique slot index resolves simultaneous invitations from multiple server instances.
    const rows = await Member.find({org_id,seat_type}).select('seat_number')
    const used = new Set(rows.map(row=>row.seat_number))
    // Downgrades can leave occupied slots beyond capacity. Limit candidates
    // to the first N free numbers, where N counts actual remaining seats.
    let available = capacity - rows.length
    for (let slot=1; slot<=capacity && available>0; slot++) {
      if (used.has(slot)) continue
      available--
      try {
        const member = await Member.create({org_id,user_id,role,seat_type,status:'pending',seat_number:slot})
        return res.status(201).json({member:{id:member._id,status:member.status}})
      } catch (err) {
        if (err.code!==11000) throw err
        if (err.keyPattern?.user_id) return fail(res,409,'This account already has an invitation.')
        if (!err.keyPattern?.seat_number) throw err
      }
    }
    return fail(res,409,'No '+seat_type+' seats available.')
  } catch (err) { next(err) }
}

export async function respondToInvite(req, res, next) {
  const {org,membership} = req.team
  const action = req.body?.action
  if (!['accept','decline'].includes(action)) return fail(res,400,'Choose accept or decline.')
  if (membership.status!=='pending' || !membership._id.equals(req.params.memberId)) return fail(res,404,'Invitation not found.')
  if (action==='accept' && !canJoin(org)) return fail(res,409,'The organization plan is inactive.')
  const filter = {_id:membership._id,org_id:org._id,user_id:membership.user_id,status:'pending'}
  try {
    if (action==='accept') {
      // After a downgrade, existing members keep priority, then the oldest
      // pending reservations. Simultaneous responses use the same ordering.
      const tier = membership.seat_type
      const seats = await Member.find({org_id:org._id,seat_type:tier})
        .select('status').sort({createdAt:1,_id:1}).lean()
      const reserved = seats.filter(seat=>seat.status!=='pending').length
      const position = seats.filter(seat=>seat.status==='pending')
        .findIndex(seat=>seat._id.equals(membership._id))
      if (position<0) return fail(res,409,'Invitation already handled.')
      if (reserved+position>=org['seats_'+tier]) return fail(res,409,'No '+tier+' seats available.')
    }
    const row = action==='accept'
      ? await Member.findOneAndUpdate(filter,{$set:{status:'active'}})
      : await Member.findOneAndDelete(filter)
    if (!row) return fail(res,409,'Invitation already handled.')
    res.json({success:true})
  } catch (err) { next(err) }
}

export async function changeRole(req, res, next) {
  const {org,membership} = req.team
  if (membership.status!=='active' || membership.role!=='owner') return fail(res,403,'Owner access required.')
  const parsed = role.safeParse(req.body?.role)
  if (!parsed.success) return fail(res,400,'Choose admin or member.')
  try {
    const member = await Member.findOneAndUpdate(
      {_id:req.params.memberId,org_id:org._id,role:{$ne:'owner'},status:'active'},
      {$set:{role:parsed.data}}, {runValidators:true})
    if (!member) return fail(res,404,'Member unavailable.')
    res.json({success:true})
  } catch (err) { next(err) }
}

export async function removeMember(req, res, next) {
  const {org,membership} = req.team
  if (membership.status!=='active' || !manager(membership)) return fail(res,403,'Administrator access required.')
  const allowed = membership.role==='owner' ? ['admin','member'] : ['member']
  try {
    const removed = await Member.findOneAndDelete({_id:req.params.memberId,org_id:org._id,role:{$in:allowed}})
    if (!removed) return fail(res,404,'Member unavailable.')
    res.json({success:true})
  } catch (err) { next(err) }
}
