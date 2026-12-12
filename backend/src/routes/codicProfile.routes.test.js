import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { PNG } from 'pngjs'
import CodicProfile from '../models/CodicProfile.js'

mock.module('../middleware/auth.js', { exports: {
  requireAuth(req, res, next) {
    const id = req.headers.authorization
    if (!id) return res.sendStatus(401)
    req.user = { id, viaApiKey: id === 'cli' }
    return next()
  },
} })
const { default: router } = await import('./codicProfile.routes.js')
const app = express()
app.use(express.json(), router)
const client = request(app)
const initial = { name: 'Alex Chen', username: 'a_chen', avatar: '', isPublic: false, revision: 0 }
const put = (profile, user='first') => client.put('/profile').set('Authorization',user).send(profile)
const get = (user='first') => client.get('/profile').set('Authorization',user)

test('only authenticated account sessions can read and change profile details', async ()=>{
  await client.get('/profile').expect(401)
  await client.put('/profile').send(initial).expect(401)
  await get('cli').expect(403)
  await put(initial,'cli').expect(403)
})

test('private defaults, strict fields and invalid names, photos or versions', async t=>{
  t.mock.method(CodicProfile,'findById',async id=>{assert.equal(id,'first');return null})
  assert.deepEqual((await get().expect(200)).body.profile, {...initial,name:'',username:''})
  for (const invalid of [
    { name:' ' }, { name:'a\nb' }, { username:'a!' }, { username:'x'.repeat(31) }, { revision:-1 },
    {isPublic:'yes'}, { user_id:'second' }, {avatar:'https://example.org/photo'}, {avatar:'data:image/png;base64,YWJj'},
    { avatar:'data:image/png;base64,'+PNG.sync.write(new PNG({width:32,height:32})).toString('base64') },
  ]) await put({...initial,...invalid}).expect(400)
})

test('only opted-in accounts are discoverable, and owner fields stay private',async t=>{
  t.mock.method(CodicProfile,'findOne',async query=>{
    assert.equal(query.isPublic,true)
    return query.username==='a_chen' ? {...initial,isPublic:true,_id:'first',email:'me@example.test'} : null
  })
  await client.get('/profiles/no_one').expect(404)
  await client.get('/profiles/x').expect(404)
  const {body} = await client.get('/profiles/A_CHEN').expect(200)
  assert.deepEqual(body.profile,{username:'a_chen',name:'Alex Chen',avatar:''})
})

test('writes use account id and revision, normalize PNG and text, and report conflicts',async t=>{
  t.mock.method(CodicProfile,'init',async()=>{})
  const avatar = 'data:image/png;base64,'+PNG.sync.write(new PNG({width:96,height:96,fill:true})).toString('base64')
  t.mock.method(CodicProfile,'findOneAndUpdate',async (query,update,options)=>{
    assert.equal(query._id,'first')
    assert.equal(options.upsert, query.revision === 0)
    assert.equal(update.$inc.revision,1)
    if (query.revision === 1) return null
    if (query.revision === 2) throw Object.assign(new Error(), {code:11000,keyPattern:{username:1}})
    if (query.revision === 3) throw Object.assign(new Error(), {code:11000,keyPattern:{_id:1}})
    return {...update.$set, revision:1}
  })
  const {body} = await put({...initial,name:'  Alex Chen ',username:'A_CHEN',avatar}).expect(200)
  assert.deepEqual(body.profile,{...initial,avatar,revision:1})
  for (const revision of [1,2,3]) await put({...initial,revision}).expect(409)
})

test('MongoDB persists updates, reserves names and removes public access immediately', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async ()=>{
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const { default: mongoose } = await import('mongoose')
  const mongo = await MongoMemoryServer.create({instance:{ip:'127.0.0.1',dbName:'codic_profile_test'}})
  try {
    await mongoose.connect(mongo.getUri())
    const results = await Promise.all([put(initial),put({...initial,username:'A_CHEN'},'other')])
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
    const user = results[0].status===200 ? 'first' : 'other'
    assert.deepEqual((await get(user)).body.profile, {...initial,revision:1})
    await client.get('/profiles/a_chen').expect(404)
    await put({...initial,revision:1,isPublic:true},user).expect(200)
    await client.get('/profiles/a_chen').expect(200)
    await put({...initial,revision:1},user).expect(409)
    await put({...initial,revision:2},user).expect(200)
    await client.get('/profiles/a_chen').expect(404)
  } finally { await mongoose.disconnect(); await mongo.stop() }
})
