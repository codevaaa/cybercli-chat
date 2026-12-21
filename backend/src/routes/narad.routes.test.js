import {mock,test} from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import {publicAddress} from '../services/naradWorker.mjs'

mock.module('../middleware/auth.js',{exports:{requireAuth(req,res,next){
  if(!req.headers.authorization)return res.sendStatus(401)
  req.user={id:req.headers.authorization,viaApiKey:req.headers.authorization==='api'}
  next()
}}})
const {naradRoutes}=await import('./narad.routes.js')
function fixture(start){
  const app=express()
  app.use(express.json(),naradRoutes(start))
  return (body,user='one',path='control')=>request(app).post('/'+path).set('Authorization',user).send(body)
}
test('only signed-in, consenting owners can run and end sessions',async()=>{
  let ended=0
  const send=fixture(async()=>({drive:async cmd=>cmd,end:()=>ended++}))
  await send({consent:true},'','connect').expect(401)
  await send({consent:true},'api','connect').expect(403)
  await send({},'one','connect').expect(400)
  const {body:{id}}=await send({consent:true},'one','connect').expect(200)
  await send({consent:true},'one','connect').expect(409)
  await send({id,type:'end'},'two').expect(410)
  const control=(type,more={})=>send({id,type,tab:1,...more})
  await control('open',{url:'file:///etc/hosts'}).expect(400)
  await control('open',{url:'https://example.org',extra:'discard'}).expect(200,{type:'open',url:'https://example.org',tab:1})
  await control('click',{x:100,y:100}).expect(400)
  await control('link',{text:'Details'}).expect(200)
  await control('control',{manual:true}).expect(200)
  await control('scroll',{agent:true,delta:100}).expect(403)
  await control('scroll',{delta:-400}).expect(200)
  await control('scroll',{delta:3000}).expect(400)
  await control('text',{text:'contact',key:'Enter'}).expect(200)
  await control('key',{key:'Tab'}).expect(200)
  await control('key',{key:'Control+S'}).expect(400)
  await control('click',{x:10,y:120}).expect(200)
  await control('click',{x:9999,y:120}).expect(400)
  for(const type of ['back','forward','view','reload','close'])await control(type).expect(200)
  await control('end').expect(204)
  await control('view').expect(410)
  assert.equal(ended,1)
})
test('never expose provider failures or reuse a broken worker',async()=>{
  const unavailable=fixture(async()=>{throw Error('hidden')})
  const bad=await unavailable({consent:true},'one','connect').expect(503)
  assert.ok(!bad.text.includes('hidden'))
  const send=fixture(async()=>({end(){},drive:async cmd=>{
    if(cmd.type==='view')return {failed:true}
    throw Error('hidden')
  }}))
  const {body:{id}}=await send({consent:true},'one','connect').expect(200)
  await send({id,type:'view',tab:1}).expect(422)
  await send({id,type:'reload',tab:1}).expect(410)
  await send({id,type:'view',tab:1}).expect(410)
})
test('browser only accepts public HTTPS hostnames on standard ports',()=>{
  for(const url of ['https://127.0.0.1','https://[::1]','https://localhost','https://demo.local',
    'http://example.org','https://u:p@example.org','https://example.org:8080','data:text/html,a','javascript:void(0)',null])
    assert.equal(publicAddress(url),false)
  assert.equal(publicAddress('https://example.org/page'),true)
})
