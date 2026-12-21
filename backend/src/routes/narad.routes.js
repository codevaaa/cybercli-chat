import {Router} from 'express'
import {randomUUID} from 'node:crypto'
import {rateLimit} from 'express-rate-limit'
import {requireAuth} from '../middleware/auth.js'
import {publicAddress} from '../services/naradWorker.mjs'
import {startBrowser} from '../services/naradSandbox.js'

function action(body,manual){
  const {type,tab,url,delta,x,y,text,key}=body
  if(!Number.isSafeInteger(tab)||tab<0)return null
  switch(type){
    case 'link':return typeof text==='string' && text.trim() && text.length<=100 ? {type,tab,text}:null
    case 'open':return publicAddress(url)?{type,tab,url}:null
    case 'close':case 'view':case 'back':case 'forward':case 'reload':return {type,tab}
    case 'scroll':return Number.isInteger(delta)&&Math.abs(delta)<=1200?{type,tab,delta}:null
  }
  if(!manual)return null
  if(type==='click' && Number.isInteger(x)&&x>=0&&x<1120&&Number.isInteger(y)&&y>=0&&y<700)return {type,tab,x,y}
  if(type==='text' && typeof text==='string' && text.length<=512)return {type,tab,text,key:['Enter','Escape','ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(key)?key:undefined}
  if(type==='key' && ['Enter','Tab','Escape','Backspace','ArrowDown','ArrowUp','ArrowRight','ArrowLeft'].includes(key))return {type,tab,key}
  return null
}

export function naradRoutes(start=startBrowser){
  const router=Router()
  const sessions=new Map()
  const limit=(count,windowMs)=>rateLimit({limit:count,windowMs,keyGenerator:req=>String(req.user.id)})
  router.use(requireAuth,(req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    if(!req.user?.id || req.user.viaApiKey)return res.sendStatus(403)
    next()
  })
  function close(s){
    if(sessions.get(s.owner)===s)sessions.delete(s.owner)
    clearTimeout(s.timer)
    s.client?.end()
  }
  function touch(s){
    clearTimeout(s.timer)
    s.timer=setTimeout(()=>close(s),Math.max(0,Math.min(120000,s.expires-Date.now())))
    s.timer.unref()
  }
  router.post('/connect',limit(4,600000),async(req,res)=>{
    const owner=String(req.user.id)
    if(req.body?.consent!==true)return res.sendStatus(400)
    if(sessions.has(owner))return res.status(409).json({error:'Close your other browser or wait two minutes and reconnect.'})
    if(sessions.size>=4)return res.sendStatus(503)
    const s={id:randomUUID(),owner,manual:false,expires:Date.now()+580000}
    sessions.set(owner,s)
    res.once('close',()=>{if(!res.writableEnded)close(s)})
    touch(s)
    try{
      s.client=await start()
      if(sessions.get(owner)!==s || res.destroyed){close(s);return}
      touch(s)
      res.json({id:s.id,expires:s.expires})
    }catch{
      close(s)
      console.warn('[Narad] Browser unavailable')
      if(!res.destroyed)res.sendStatus(503)
    }
  })
  router.post('/control',limit(90,60000),async(req,res)=>{
    const s=sessions.get(String(req.user.id))
    if(!s || s.id!==req.body?.id)return res.sendStatus(410)
    const {type,manual}=req.body
    if(type==='end'){close(s);return res.sendStatus(204)}
    if(type==='control' && typeof manual==='boolean'){
      s.manual=manual
      touch(s)
      return res.json({manual})
    }
    if(s.busy)return res.sendStatus(409)
    if(s.manual && req.body.agent===true)return res.sendStatus(403)
    const cmd=action(req.body,s.manual)
    if(!cmd)return res.sendStatus(400)
    if(type!=='view')touch(s)
    s.busy=true
    try{
      const result=await s.client.drive(cmd)
      if(result.failed)return res.sendStatus(422)
      if(sessions.get(s.owner)!==s)return res.sendStatus(410)
      res.json(result)
    }catch{close(s);res.sendStatus(410)}
    finally{s.busy=false}
  })
  return router
}
