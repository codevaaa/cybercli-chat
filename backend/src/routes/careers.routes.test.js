import {test,mock} from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import express from 'express'
import mongoose from 'mongoose'
import careers,{listApplications} from './careers.routes.js'
import {responseLanguage} from '../lib/responseLanguage.js'
import {LANGUAGES} from '../../../frontend/src/lib/languages.js'

const role={slug:'design',title:'Designer',location:'Remote',type:'Contract',description:'Review accessibility in a web app.'}
const form={name:'Avery',email:'Test@example.test',portfolio:'https://example.test/',note:'My team improved contrast for small screens.',role:'design',consent:true}
const app=express()
app.use(express.json())
app.use('/careers',careers)
const client=request(app)
test('public openings, submissions, duplicate receipt and rate limit',async t=>{
  const original=process.env.CAREERS_OPENINGS_JSON
  t.after(()=>{if(original===undefined)delete process.env.CAREERS_OPENINGS_JSON;else process.env.CAREERS_OPENINGS_JSON=original})
  process.env.CAREERS_OPENINGS_JSON='[]'
  assert.deepEqual((await client.get('/careers')).body.roles.map(r=>r.slug),['general'])
  await client.get('/careers/admin').expect(404)
  process.env.CAREERS_OPENINGS_JSON=JSON.stringify([role,role])
  await client.get('/careers').expect(503)
  process.env.CAREERS_OPENINGS_JSON=JSON.stringify([role])
  assert.deepEqual((await client.get('/careers')).body.roles[0],role)
  const entries=new Map()
  const model=mongoose.model('CareerApplication')
  t.mock.method(model,'create',async row=>{
    if(entries.has(row._id))throw Object.assign(new Error(),{code:11000,keyPattern:{_id:1}})
    entries.set(row._id,row)
  })
  await client.post('/careers').send({...form,consent:false}).expect(400)
  await client.post('/careers').send({...form,portfolio:'http://example.test'}).expect(400)
  await client.post('/careers').send({...form,role:'closed'}).expect(410)
  await client.post('/careers').send(form).expect(200,{received:true})
  await client.post('/careers').send({...form,name:'Changed',email:form.email.toLowerCase()}).expect(200,{received:true})
  assert.equal(entries.size,1)
  assert.equal([...entries.values()][0].name,'Avery')
  await client.post('/careers').send(form).expect(429)
  const admin=express()
  admin.get('/inbox',listApplications)
  const query={sort(){return this},skip(){return this},limit(){return this},async lean(){return Array(26).fill(form)}}
  t.mock.method(model,'find',()=>query)
  const res=await request(admin).get('/inbox').expect(200)
  assert.equal(res.body.hasMore,true)
  assert.equal(res.body.applications.length,25)
  assert.match(res.headers['cache-control'],/no-store/)
  await request(admin).get('/inbox?page=-1').expect(400)
})
test('each language in the settings menu has a distinct response instruction',()=>{
  assert.equal(new Set(LANGUAGES.map(({code})=>responseLanguage(code.toLowerCase()))).size,LANGUAGES.length)
  for(const {code} of LANGUAGES)assert.ok(responseLanguage(code))
  for(const code of ['constructor','en\nextra text',{},[],null])assert.equal(responseLanguage(code),undefined)
})
