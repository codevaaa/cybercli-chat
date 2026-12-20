import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import Thread from '../models/Thread.js'
import Message from '../models/Message.js'

test('streamed usage reaches daily chat history without counting other users or inventing counts', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async () => {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const mongo = await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  try {
    await mongoose.connect(mongo.getUri())
    mock.module('../middleware/auth.js',{exports:{
      requireAuth(req,res,next) { req.user={id:'demo',plan:'pro'}; next() },
    }})
    mock.module('../services/llm/gateway.js',{exports:{llmGateway:{
      async *complete(options) {
        assert.equal(options.wantMeta,true)
        yield {type:'token',content:'Hello'}
        yield {type:'usage',usage:{inputTokens:18,outputTokens:6},model:'Studio',provider:'demo'}
        yield {type:'done'}
      },
    }}})
    const replies = [{modelId:'alpha',label:'Writer',content:'First take',elapsed:8},{modelId:'beta',label:'Reader',content:'Another view',elapsed:17}]
    mock.module('../services/llm/councilEngine.js',{exports:{
      async *runCouncilStream() {
        yield {type:'council_responses',content:JSON.stringify(replies)}
        yield {type:'token',content:'Summary'}
        yield {type:'done'}
      },
    }})
    const app = express()
    app.use(express.json())
    app.use('/chat',(await import('./chat.routes.js')).default)
    app.use('/usage',(await import('./usage.routes.js')).default)
    const thread = await Thread.create({user_id:'demo'})
    const message = {thread_id:thread.id,role:'assistant',content:'Earlier reply',model:'auto'}
    await Message.create({...message,user_id:'demo'})
    await Message.create({...message,user_id:'other',tokens_in:999})
    const stream = await request(app).post('/chat/'+thread.id+'/messages')
      .send({messages:[{role:'user',content:'Hi'}]}).expect(200)
    assert.ok(stream.text.includes('[DONE]'))
    const {body} = await request(app).get('/usage/history?days=7').expect(200)
    assert.equal(body.history.length,1)
    const {model,measured,requests,tokens_in,tokens_out} = body.history[0]
    assert.deepEqual([model,measured,requests,tokens_in,tokens_out],['auto',1,2,18,6])
    const council = await request(app).post('/chat/'+thread.id+'/messages')
      .send({messages:[{role:'user',content:'Compare options'}],model:'council'}).expect(200)
    assert.ok(council.text.includes('council_responses'))
    const {body:{messages}} = await request(app).get('/chat/'+thread.id+'/messages').expect(200)
    assert.ok(messages.every(m=>m.user_id==='demo'))
    assert.deepEqual(messages.find(m=>m.content==='Summary').councilResponses,replies.map(({content},i)=>({content,label:'Reviewer '+(i+1)})))
    assert.equal(messages.find(m=>m.content==='Hello').councilResponses,undefined)
  } finally {
    await mongoose.disconnect()
    await mongo.stop()
  }
})
