import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import { generationBudget, webTurns } from './generationBudget.js'
import UsageAnalytics from '../models/UsageAnalytics.js'

test('web generations enforce shared limits, debit measured usage once and release slots', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
},async()=>{
  const {MongoMemoryServer}=await import('mongodb-memory-server')
  const mongo=await MongoMemoryServer.create({instance:{ip:'127.0.0.1'}})
  try {
    await mongoose.connect(mongo.getUri())
    const held = Promise.withResolvers()
    const release = Promise.withResolvers()
    const app = express().use(express.json())
    app.post('/',(req,res,next)=>{
      if (req.get('user')) req.user={id:req.get('user'),plan:'free'}
      next()
    },generationBudget,async(req,res)=>{
      const budget = res.locals.budget
      if (req.body.hold) {
        held.resolve()
        await release.promise
      }
      if (req.body.nonstream) budget.result({content:'okay'})
      else {
        budget.chunk({type:'token',content:'okay'})
        budget.chunk({type:'usage',usage:{inputTokens:12,outputTokens:7}})
      }
      res.json({max:budget.maxTokens})
    })
    const post=(user,body={})=>request(app).post('/').set('user',user).send({
      messages:[{role:'user',content:'Hi'}],...body,
    })
    await post('demo',{messages:[null]}).expect(400)
    await post('demo',{max_tokens:-2}).expect(400)
    await post('demo',{messages:[{content:'x'.repeat(65000)}]}).expect(413)
    const first=post('demo',{hold:true}).expect(200).then(r=>r)
    await held.promise
    try { await post('demo').expect(429) } finally { release.resolve() }
    await first
    async function checkUsage(expected) {
      for (let i=0;i<80;i++) {
        const row=await UsageAnalytics.findOne({user_id:'demo'})
        if(row?.quota.tokens_used_this_month===expected) return
        await new Promise(resolve=>setTimeout(resolve,10))
      }
      assert.fail('Incorrect usage total')
    }
    await checkUsage(19)
    await post('demo',{nonstream:true}).expect(200)
    await checkUsage(21)
    await UsageAnalytics.updateOne({user_id:'demo'},{$set:{'quota.monthly_token_limit':22}})
    await post('demo').expect(429)
    assert.equal((await webTurns.get('user:demo')).totalHits,3)
    for(let i=0;i<50;i++) await webTurns.increment('user:hour')
    await post('hour').expect(429)
    await post('').expect(200)
    assert.equal(await UsageAnalytics.countDocuments({user_id:''}),0)
  }finally{
    await mongoose.disconnect()
    await mongo.stop()
  }
})
