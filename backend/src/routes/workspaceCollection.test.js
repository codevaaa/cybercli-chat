import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import Thread from '../models/Thread.js'


test('projects supply instructions to chat and workflows round-trip editable drafts', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async () => {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const mongo = await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  try {
    await mongoose.connect(mongo.getUri())
    let received
    mock.module('../middleware/auth.js',{exports:{
      requireAuth(req,res,next) { req.user={id:req.get('x-user') || 'demo'}; next() },
    }})
    mock.module('../services/llm/gateway.js',{exports:{llmGateway:{
      async *complete(options) {
        received=options
        yield {type:'token',content:'Hello'}
        yield {type:'usage',usage:{inputTokens:18,outputTokens:6},model:'Studio',provider:'demo'}
        yield {type:'done'}
      },
    }}})
    const app = express()
    app.use(express.json())
    app.use('/chat',(await import('./chat.routes.js')).default)


    app.use('/projects',(await import('./projects.routes.js')).default)
    app.use('/workflows',(await import('./workflows.routes.js')).default)
    const client=request(app)
    const model='codeva/arjun'
    const fields={name:'Release',description:'Notes',model}
    await client.post('/projects').send({name:'  '}).expect(400)
    const {body:project}=await client.post('/projects').send(fields).expect(201)
    assert.equal(project.model,model)
    const path='/projects/'+project._id
    await client.put(path).send({custom_instructions:'Use numbered lists'}).expect(200)
    await client.get(path).set('x-user','other').expect(404)
    await client.post('/chat').set('x-user','other').send({project_id:project._id}).expect(404)
    const {body:thread}=await client.post('/chat').send({project_id:project._id,model_id:model}).expect(200)
    await client.post('/chat/'+thread._id+'/messages').send({messages:[{role:'user',content:'Hello'}]}).expect(200)
    assert.equal(received.model,model)
    assert.ok(received.messages.some(m=>m.role==='system' && m.content.includes('Use numbered lists')))
    const {body:legacy}=await client.post('/chat').send({model_id:'groq/llama-3.1-8b'}).expect(200)
    assert.equal(legacy.model_id,'auto')
    await client.post('/chat/'+legacy._id+'/messages').send({messages:[{role:'user',content:'Hello'}]}).expect(200)
    assert.equal(received.model,'auto')
    await client.delete(path).expect(200)
    assert.equal((await Thread.findById(thread._id)).project_id,null)
    await client.post('/workflows').send({...fields,prompt:'  '}).expect(400)
    const {body:{workflow}}=await client.post('/workflows').send({...fields,prompt:'First draft'}).expect(201)
    const url='/workflows/'+workflow._id
    const revised={...fields,prompt:'Second draft'}
    await client.put(url).set('x-user','other').send(revised).expect(404)
    await client.put(url).send(revised).expect(200)
    const {body}=await client.get(url).expect(200)
    assert.equal(body.workflow.prompt,revised.prompt)
    assert.equal(body.workflow.model,model)
    await client.delete(url).expect(200)
    await client.get(url).expect(404)
  } finally {
    await mongoose.disconnect()
    await mongo.stop()
  }
})
