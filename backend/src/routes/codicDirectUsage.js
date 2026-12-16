import { Router } from 'express'
import { createHash } from 'node:crypto'
import rateLimit from 'express-rate-limit'
import { z } from 'zod'
import Usage from '../models/CodicDirectUsage.js'
import { CodicRateLimitStore } from '../services/CodicRateLimitStore.js'

const router=Router()
const tokens=z.number().int().min(0).max(100000000)
const schema=z.object({
  eventId:z.string().uuid(),provider:z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  model:z.string().regex(/^[a-zA-Z0-9_.-][a-zA-Z0-9_./:+@-]{0,159}$/),
  inputTokens:tokens,outputTokens:tokens
}).strict()
router.use((req,res,next)=>{
  res.set('Cache-Control','private, no-store')
  if(req.user?.viaApiKey) return res.sendStatus(403)
  next()
})
router.post('/',rateLimit({
  windowMs:60000, limit:240,keyGenerator:req=>String(req.user.id),
  store:new CodicRateLimitStore({prefix:'codic-direct-usage'}),
}),async(req,res,next)=>{
  const parsed=schema.safeParse(req.body)
  if(!parsed.success) return res.sendStatus(400)
  const {eventId,...counts}=parsed.data
  const user_id=req.user.id
  const _id=createHash('sha256').update(JSON.stringify([user_id,eventId])).digest('hex')
  try{
    await Usage.create({_id,user_id,...counts})
    return res.json({accepted:true})
  }catch(error){
    if(error.code===11000) return res.json({accepted:false})
    next(error)
  }
})
router.get('/',async(req,res,next)=>{
  const days=Number(req.query.days??30)
  if(![1,7,30,90].includes(days)) return res.sendStatus(400)
  const through=new Date().toISOString().slice(0,10)
  const start=new Date(Date.parse(through)-(days-1)*86400000)
  try{
    const rows=await Usage.aggregate([
      {$match:{user_id:req.user.id,recorded:{$gte:start}}},
      {$group:{_id:{provider:'$provider',model:'$model',date:{$dateToString:{format:'%Y-%m-%d',date:'$recorded'}}},
        inputTokens:{$sum:'$inputTokens'},outputTokens:{$sum:'$outputTokens'},requests:{$sum:1}}},
      {$sort:{'_id.date':1}},{$limit:5001}
    ]).option({maxTimeMS:5000})
    if(rows.length>5000) return res.status(422).json({error:'Select a shorter period.'})
    const totals={inputTokens:0,outputTokens:0,requests:0}
    const dates=new Map(),models=new Map(),providers=new Map()
    for(const {_id:{date,provider,model},inputTokens,outputTokens,requests} of rows){
      const day=dates.get(date)??{date,inputTokens:0,outputTokens:0,requests:0}
      for(const row of [day,totals]){
        row.inputTokens+=inputTokens
        row.outputTokens+=outputTokens
        row.requests+=requests
      }
      dates.set(date,day)
      for(const [map,fields] of [[models,{provider,model}],[providers,{provider,date}]]){
        const key=JSON.stringify(fields)
        const row=map.get(key)??{...fields,tokens:0,requests:0}
        row.tokens+=inputTokens+outputTokens
        row.requests+=requests
        map.set(key,row)
      }
    }
    res.json({scope:'direct',through,days,totals,daily:[...dates.values()],
      byModel:[...models.values()].sort((a,b)=>b.tokens-a.tokens),providerDays:[...providers.values()]})
  }catch(error){next(error)}
})
router.delete('/',async(req,res,next)=>{
  try{
    await Usage.deleteMany({user_id:req.user.id})
    res.json({cleared:true})
  }catch(error){next(error)}
})
export default router
