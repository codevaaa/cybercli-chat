import {test, mock} from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import User from '../models/User.js'
import Organization from '../models/Organization.js'
import Member from '../models/OrganizationMember.js'

mock.module('../middleware/auth.js', {exports:{requireAuth(req,res,next) {
  const id = req.get('x-account')
  if (!id) return res.sendStatus(401)
  req.user = {id, viaApiKey: Boolean(req.get('x-api'))}
  next()
}}})
const {default:router} = await import('./org.routes.js')
const app = express()
app.use(express.json(), router)
const api = request(app)
const call = (account, method, path) => api[method](path).set('x-account', account)
const list = account => call(account,'get','/')

test('organization sign-in and identifier checks', async () => {
  await api.get('/').expect(401)
  await list('owner').set('x-api','1').expect(403)
  await call('owner','get','/invalid').expect(400)
})

test('organization seats and invitations', {skip:!process.env.MONGOMS_SYSTEM_BINARY}, async t => {
  const {MongoMemoryServer} = await import('mongodb-memory-server')
  const db = await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  t.after(async () => {
    await mongoose.disconnect()
    await db.stop()
  })
  await mongoose.connect(db.getUri())
  await Promise.all([User.init(), Organization.init(), Member.init()])
  const [owner] = await User.create(['owner','one','two','three','four'].map(name=>({
    supabase_id:name, name, email:name+'@example.test'
  })))
  const create = async name => {
    const org = await Organization.create({
      name,owner_id:owner._id,seats_standard:3,seats_premium:1,
      stripe_subscription_id:'sub_'+name, billing_email:owner.email
    })
    const member = await Member.create({org_id:org._id,user_id:owner._id,role:'owner'})
    return {org,member}
  }
  const {org,member} = await create('First')
  const {org:other} = await create('Second')
  const base = '/'+org.id
  const view = account => call(account,'get',base)
  const invite = (name, extra={}, account='owner') => call(account,'post',base+'/members/invite')
    .send({email:name+'@example.test', ...extra})
  const reply = (account, id, action) => call(account,'post',base+'/invitations/'+id).send({action})
  const change = (account, id, role) => call(account,'patch',base+'/members/'+id).send({role})
  const remove = (account, id) => call(account,'delete',base+'/members/'+id)
  await t.test('directory and settings only expose supported fields',async () => {
    await list('unknown').expect(404)
    await view('unknown').expect(404)
    await view('one').expect(403)
    const {organizations} = (await list('owner').expect(200)).body
    assert.equal(organizations.length,2)
    assert.ok(organizations.every(o => !o.stripe_subscription_id && !o.billing_email && o.my_role==='owner'))
    await call('owner','put',base).send({name:'A',seats_standard:10}).expect(400)
    const update = await call('owner','put',base).send({name:'  New name  '}).expect(200)
    assert.equal(update.body.organization.name,'New name')
    await invite('unknown').expect(404)
    await invite('owner').expect(409)
    await invite('one',{role:'owner'}).expect(400)
    await remove('owner','invalid').expect(400)
    await remove('owner',member.id).expect(404)
    await change('owner',member.id,'member').expect(404)
  })

  const first = (await invite('ONE',{role:'admin'}).expect(201)).body.member.id
  const second = (await invite('two').expect(201)).body.member.id
  await t.test('pending admins cannot manage the team or view the roster', async () => {
    const {invitations,organizations} = (await list('one').expect(200)).body
    assert.equal(organizations.length,0)
    assert.equal(invitations[0].membership_id,first)
    await view('one').expect(403)
    await call('one','put',base).send({name:'Other'}).expect(403)
    await invite('three',{},'one').expect(403)
    await reply('one',second,'accept').expect(404)
    await reply('one',first,'other').expect(400)
    await change('owner',first,'member').expect(404)
    await invite('three').expect(409)
    await reply('one',first,'accept').expect(200)
    await reply('one',first,'accept').expect(404)
    await reply('two',second,'decline').expect(200)
    assert.equal((await list('two')).body.invitations.length,0)
  })

  await t.test('role changes are scoped to owners and their own organization',async () => {
    await invite('two',{role:'admin'},'one').expect(403)
    const id = (await invite('two',{},'one').expect(201)).body.member.id
    await reply('two',id,'accept').expect(200)
    await change('one',id,'admin').expect(403)
    await change('owner',id,'owner').expect(400)
    await call('owner','delete','/'+other.id+'/members/'+id).expect(404)
    await change('owner',id,'admin').expect(200)
    await remove('one',id).expect(404)
    await change('owner',id,'member').expect(200)
    await remove('two',first).expect(403)
    await remove('one',member.id).expect(404)
    await remove('one',id).expect(200)
    await view('two').expect(403)
    await change('owner',first,'member').expect(200)
  })

  await t.test('simultaneous reservations cannot oversell either tier or duplicate a user',async () => {
    const pair = async (a,b) => {
      const results = await Promise.all([a,b])
      assert.deepEqual(results.map(r=>r.status).sort(),[201,409])
      return results.find(r=>r.status===201).body.member.id
    }
    const id = await pair(invite('two'),invite('three'))
    const premium = await pair(invite('four',{seat_type:'premium'}),invite('four',{seat_type:'premium'}))
    const info = (await view('one').expect(200)).body
    assert.deepEqual(info.seats,{standard:3,premium:1})
    assert.equal(info.members.length,2)
    assert.equal((await view('owner')).body.members.length,4)
    await remove('owner',id).expect(200)
    await remove('owner',premium).expect(200)
    const duplicate = await pair(invite('two'),invite('two',{seat_type:'premium'}))
    await remove('owner',duplicate).expect(200)
  })

  await t.test('canceled plans still allow declining reservations',async () => {
    const id = (await invite('two').expect(201)).body.member.id
    await Organization.updateOne({_id:org._id},{$set:{status:'canceled'}})
    await reply('two',id,'accept').expect(409)
    await invite('three').expect(409)
    await reply('two',id,'decline').expect(200)
  })

  await t.test('downgrading with a high-numbered reservation cannot oversell',async () => {
    await Organization.updateOne({_id:org._id},{$set:{status:'active',seats_standard:4}})
    const id = (await invite('two').expect(201)).body.member.id
    const last = (await invite('three').expect(201)).body.member.id
    await remove('owner',id).expect(200)
    await Organization.updateOne({_id:org._id},{$set:{seats_standard:3}})
    await invite('four').expect(409)
    await Organization.updateOne({_id:org._id},{$set:{seats_standard:2}})
    await reply('three',last,'accept').expect(409)
    await remove('owner',first).expect(200)
    await reply('three',last,'accept').expect(200)
  })

  await t.test('a smaller plan gives priority to the oldest invitation even during concurrent responses',async () => {
    await Organization.updateOne({_id:org._id},{$set:{seats_standard:4}})
    const earlier = (await invite('one').expect(201)).body.member.id
    const later = (await invite('two').expect(201)).body.member.id
    await Organization.updateOne({_id:org._id},{$set:{seats_standard:3}})
    await Promise.all([reply('two',later,'accept').expect(409),reply('one',earlier,'accept').expect(200)])
    await reply('two',later,'decline').expect(200)
    assert.equal((await view('owner')).body.seats.standard,3)
  })
})
