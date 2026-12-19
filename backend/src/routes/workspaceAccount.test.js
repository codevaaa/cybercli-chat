import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import CodicDevice from '../models/CodicDevice.js'
import CodicAuthHandoff from '../models/CodicAuthHandoff.js'
import UserSettings from '../models/UserSettings.js'

test('workspace preferences, profile changes and account cleanup stay scoped to the signed-in user', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async () => {
  const {MongoMemoryServer} = await import('mongodb-memory-server')
  const server = await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  try {
    await mongoose.connect(server.getUri())
    const deleted = []
    mock.module('../middleware/auth.js',{exports:{
      requireAuth(req,res,next) { req.user={id:'avery',viaApiKey:req.headers['x-fixture']==='api'}; next() }
    }})
    mock.module('../config/supabase.js',{exports:{default:{auth:{admin:{
      async deleteUser(id) { deleted.push(id); return {error:null} }
    }}}}})
    const app = express()
    app.use(express.json())
    app.use('/settings',(await import('./settings.routes.js')).default)
    app.use('/auth',(await import('./auth.routes.js')).default)
    const client = request(app)
    const defaults = await client.get('/settings').expect(200)
    assert.equal(defaults.body.language,'en')
    const patch = {language:'hi',appearance:'system',display_name:'River',memories:['Short answers'],save_history:false}
    await client.patch('/settings').send(patch).expect(200)
    for(const invalid of [{user_id:'other'},{appearance:'none'},{language:[]},{language:'xx'},{memories:['x'.repeat(2049)]},{two_factor:true},{save_history:'false'},{memories:[1]},{}]){
      await client.patch('/settings').send(invalid).expect(400)
    }
    const {body} = await client.get('/settings').expect(200)
    for(const [key,value] of Object.entries(patch)) assert.deepEqual(body[key],value)
    for (const Model of [CodicDevice,CodicAuthHandoff]) {
      await Model.init()
      await Model.collection.insertMany(['avery','other'].map(user_id=>({user_id,device_id:user_id,ticket_hash:user_id})))
    }
    await client.delete('/auth/delete-account').set('x-fixture','api').expect(403)
    assert.deepEqual(deleted,[])
    await client.delete('/auth/delete-account').expect(200)
    assert.deepEqual(deleted,['avery'])
    assert.equal(await UserSettings.countDocuments(),0)
    for (const Model of [CodicDevice,CodicAuthHandoff]) assert.deepEqual(await Model.distinct('user_id'),['other'])
  } finally {
    await mongoose.disconnect()
    await server.stop()
  }
})
