import {test, mock} from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import User from '../models/User.js'
import Organization from '../models/Organization.js'
import Member from '../models/OrganizationMember.js'

const id = '51785a19-9185-45f6-ba34-c1f26a567a20'
const account = {id, email:'owner@example.com'}
const sessions = []
const customers = []
const plans = []
const authPlans = []
let subscription
let syncError
let providerError
const stripe = {
  customers: {async create(data, opts) {
    customers.push({data, opts})
    return {id:'cus_team'}
  }},
  checkout: {sessions: {async create(data) {
    if (providerError) throw providerError
    sessions.push(data)
    return {url:'https://example.com/checkout'}
  }}},
  billingPortal: {sessions: {async create(data) {
    if (providerError) throw providerError
    return {url:'https://example.com/' + data.customer}
  }}},
  subscriptions: {async retrieve(subId) {
    assert.equal(subId, subscription.id)
    return subscription
  }},
  webhooks: {constructEvent(body, signature) {
    if (signature !== 'valid') throw new Error('Invalid')
    return JSON.parse(body)
  }},
}
const supabase = {
  from(table) {
    assert.equal(table, 'users')
    return {async upsert(row) {
      plans.push(row)
      return {error:syncError}
    }}
  },
  auth:{admin:{async updateUserById(userId, data) {
    authPlans.push({id:userId, plan:data.user_metadata.plan_tier})
    return {}
  }}},
}
Object.assign(process.env, {
  FRONTEND_URL:'https://example.com/,https://other.example.com',
  STRIPE_TEAM_STANDARD_PRICE_ID:'standard',
  STRIPE_TEAM_PREMIUM_PRICE_ID:'premium',
  STRIPE_TEAM_STANDARD_YEARLY_PRICE_ID:'standard-yearly',
  STRIPE_TEAM_PREMIUM_YEARLY_PRICE_ID:'',
  STRIPE_PRO_PRICE_ID:'pro',
})
mock.module('../middleware/auth.js', {exports:{requireAuth(req,res,next) {
  req.user = {...account, viaApiKey:Boolean(req.get('x-test-api'))}
  next()
}}})
mock.module('../config/stripe.js', {exports:{stripe}})
mock.module('../config/supabase.js', {exports:{default:supabase}})
const {default:router, handleWebhook} = await import('./stripe.routes.js')
const app = express()
app.post('/webhook', express.raw({type:'application/json'}), handleWebhook)
app.use(express.json(), router)
const post = (data) => request(app).post('/checkout').send(data)
const send = (type, object) => request(app).post('/webhook').set('stripe-signature','valid').send({type,data:{object}})

test('invalid requests never reach Stripe', async () => {
  for (const seats of [
    {standard:0,premium:0}, {standard:1,premium:-1}, {standard:1.5,premium:1},
    {standard:'1',premium:1}, {standard:150,premium:1}, {standard:1,premium:1,plan:'max'},
  ]) await post({plan:'team',seats}).expect(400)
  await post({plan:'team_standard'}).expect(400)
  await post({billing:'weekly'}).expect(400)
  await post({plan:'team',billing:'yearly',seats:{standard:2,premium:1}}).expect(503)
  await post({plan:'pro'}).set('x-test-api','1').expect(403)
  await request(app).post('/webhook').send({}).expect(400)
  assert.equal(customers.length,0)
  assert.equal(sessions.length,0)
})

test('team checkout, provisioning and retries', {skip:!process.env.MONGOMS_SYSTEM_BINARY}, async t => {
  const {MongoMemoryServer} = await import('mongodb-memory-server')
  const db = await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  try {
    await mongoose.connect(db.getUri())
    await Promise.all([User.init(), Organization.init(), Member.init()])
    await request(app).post('/portal').expect(404)
    await post({plan:'team',seats:{standard:0,premium:150}}).expect(200)
    assert.deepEqual(sessions[0].line_items, [{price:'premium',quantity:150}])
    await post({plan:'team',seats:{standard:3,premium:1}}).expect(200)
    const session = sessions[1]
    assert.deepEqual(session.line_items, [{price:'standard',quantity:3},{price:'premium',quantity:1}])
    assert.deepEqual(session.metadata, {plan:'team',billing:'monthly',user_id:id,standard:'3',premium:'1'})
    assert.deepEqual(session.subscription_data.metadata,session.metadata)
    assert.equal(session.success_url,'https://example.com/settings/billing?success=true')
    await request(app).post('/portal').expect(200,{url:'https://example.com/cus_team'})
    assert.equal(customers.length,1)
    const user = await User.findOne({supabase_id:id})
    assert.equal(user.stripe_customer_id,undefined)
    assert.equal(customers[0].opts.idempotencyKey,'customer-' + user._id)
    await User.updateOne({_id:user._id},{$set:{name:'Example'}})

    const event = {...session,subscription:'sub_team',payment_status:'paid'}
    const complete = 'checkout.session.completed'
    subscription = {id:'sub_team',metadata:session.metadata,customer:session.customer,status:'active',
      items:{data:[{price:{id:'standard'},quantity:3},{price:{id:'premium'},quantity:1}]}}
    await send(complete,{...event,payment_status:'unpaid'}).expect(200)
    assert.equal(await Organization.countDocuments(),0)
    await send(complete,{...event,customer:'cus_other'}).expect(500)

    await t.test('concurrent deliveries use one Mongo owner and one subscription', async () => {
      await Promise.all([send(complete,event).expect(200),send(complete,event).expect(200)])
      assert.equal(await Organization.countDocuments(),1)
      assert.equal(await Member.countDocuments(),1)
      const org = await Organization.findOne({stripe_subscription_id:'sub_team'})
      assert.equal(org.name,'Example Team')
      assert.ok(org.owner_id.equals(user._id))
      assert.equal(org.seats_standard,3)
      assert.equal(org.seats_premium,1)
      const owner = await Member.findOne({org_id:org._id,user_id:user._id})
      assert.equal(owner.role,'owner')
      assert.equal(owner.seat_type,'premium')
      assert.equal((await User.findById(user._id)).plan,'team')
      assert.deepEqual(plans.at(-1),{id,plan:'team'})
      assert.deepEqual(authPlans.at(-1),{id,plan:'team'})
    })

    await t.test('recover partial writes and apply actual quantities rather than stale metadata', async () => {
      await Member.deleteOne({user_id:user._id})
      syncError = new Error('Service unavailable')
      subscription.items.data[0].quantity = 4
      await send('checkout.session.async_payment_succeeded',event).expect(500)
      syncError = null
      await send(complete,event).expect(200)
      assert.equal(await Member.countDocuments(),1)
      assert.equal((await Organization.findOne()).seats_standard,4)
    })

    await t.test('owner follows paid tier changes, and unknown items do not replace paid seats',async () => {
      subscription.items.data = [{price:{id:'standard'},quantity:1}]
      await send('customer.subscription.updated',subscription).expect(200)
      assert.equal((await Member.findOne()).seat_type,'standard')
      subscription.items.data = [{price:{id:'unknown'},quantity:10}]
      await send('customer.subscription.updated',subscription).expect(500)
      assert.equal((await Organization.findOne()).seats_standard,1)
      subscription.items.data = [{price:{id:'premium'},quantity:2}]
      await send('customer.subscription.updated',subscription).expect(200)
      assert.equal((await Member.findOne()).seat_type,'premium')
    })

    await t.test('inactive subscriptions and late checkout notifications preserve canceled state',async () => {
      subscription.status = 'past_due'
      await send('customer.subscription.updated',subscription).expect(200)
      assert.equal((await Organization.findOne()).status,'past_due')
      subscription.status = 'canceled'
      await send('customer.subscription.deleted',subscription).expect(200)
      await send(complete,event).expect(200)
      assert.equal((await Organization.findOne()).status,'canceled')
      assert.equal((await User.findById(user._id)).plan,'free')
      assert.deepEqual(authPlans.at(-1),{id,plan:'free'})
    })

    await t.test('individual plan survives late cancellation of old team', async () => {
      await post({plan:'pro'}).expect(200)
      const personal = sessions.at(-1)
      assert.deepEqual(personal.line_items,[{price:'pro',quantity:1}])
      const old = subscription
      subscription = {id:'sub_pro',customer:'cus_team',status:'trialing',metadata:personal.metadata}
      await send(complete,{...personal,subscription:'sub_pro',payment_status:'no_payment_required'}).expect(200)
      await send('customer.subscription.deleted',old).expect(200)
      assert.equal((await User.findById(user._id)).plan,'pro')
      assert.deepEqual(authPlans.at(-1),{id,plan:'pro'})
      await send('customer.subscription.deleted',{id:'other',metadata:{}}).expect(200)
      await send('customer.subscription.updated',{id:'other',metadata:{}}).expect(200)
    })

    await t.test('Stripe failures return generic errors and preserve existing customer', async () => {
      providerError = new Error('upstream failure details')
      for (const req of [post({plan:'pro'}),request(app).post('/portal')]) {
        const res = await req.expect(502)
        assert.doesNotMatch(res.text,/upstream failure details/)
      }
      assert.equal(customers.length,1)
    })
  } finally {
    await mongoose.disconnect()
    await db.stop()
  }
})
