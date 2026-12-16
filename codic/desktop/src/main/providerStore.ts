import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { type Endpoint, type ProviderInput, modelSlug, parseModels } from '../shared/providers.js'
import { CompatibleProvider, discover, type Connection, type UsageReport } from './compatibleProvider.js'

interface Cipher {
  isEncryptionAvailable():boolean
  getSelectedStorageBackend?():string
  encryptString(plain:string):Buffer
  decryptString(encrypted:Buffer):string
}
function present({apiKey,...data}:Connection):Endpoint { return {...data,hasKey:!!apiKey} }

export function normalizedBase(value:string) {
  let u:URL
  try {u=new URL(value)} catch {throw new Error('Enter a complete API base URL.')}
  const loopback=['localhost','127.0.0.1','[::1]'].includes(u.hostname)
  if(u.protocol!=='https:' && !(loopback && u.protocol==='http:')) throw new Error('Use HTTPS or a local loopback URL.')
  if(u.username||u.password||u.search||u.hash||u.href.length>1000) throw new Error('Remove credentials, query parameters and fragments from the URL.')
  return u.href.replace(/\/+$/,'')
}

function validate(input:ProviderInput, existing?:Connection):Connection {
  if(typeof input.id!=='string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(input.id) || ['codeva','constructor','prototype','__proto__'].includes(input.id.toLowerCase())) throw new Error('Choose a unique instance ID with letters, digits, - or _.')
  if(typeof input.name!=='string'||!input.name.trim()||input.name.length>64||/[\x00-\x1f]/.test(input.name)) throw new Error('Enter a label of up to 64 characters.')
  if(!/^#[0-9a-f]{6}$/i.test(input.accent)) throw new Error('Choose an accent color.')
  const baseURL=normalizedBase(input.baseURL)
  if(input.apiKey===undefined && existing?.apiKey && existing.baseURL!==baseURL) throw new Error('Enter a new key or remove the saved key when changing the base URL.')
  const apiKey=input.apiKey??existing?.apiKey??''
  if(typeof apiKey!=='string' || apiKey.length>4096 || /[^\x21-\x7e]/.test(apiKey)) throw new Error('Check the API key for spaces or invalid characters.')
  const models=parseModels(input.models)
  return {id:input.id,name:input.name.trim(),baseURL,accent:input.accent,enabled:existing?.enabled??true,apiKey,models,discover:!models.length,
    syncUsage:input.syncUsage===undefined?existing?.syncUsage===true:input.syncUsage===true}
}

/** Registry scoped to the active desktop account and encrypted as one atomic file. */
export class ProviderStore {
  constructor(private root:string, private cipher:Cipher, private account:()=>string|null,
    private upload?:(data:UsageReport)=>Promise<unknown>) {}
  private file(){
    const id=this.account()
    if(!id) throw new Error('Sign in to manage your providers.')
    if(!this.cipher.isEncryptionAvailable() || (process.platform==='linux' && this.cipher.getSelectedStorageBackend?.()==='basic_text')) throw new Error('Secure storage is unavailable on this device.')
    return path.join(this.root,createHash('sha256').update(id).digest('hex')+'.bin')
  }
  private load(file:string):Connection[]{
    if(!existsSync(file)) return []
    try {return JSON.parse(this.cipher.decryptString(readFileSync(file)))}
    catch {throw new Error('Unable to unlock the providers on this device.')}
  }
  private save(file:string,items:Connection[]){
    if(file!==this.file()) throw new Error('Account changed. Reopen Providers.')
    mkdirSync(this.root,{recursive:true,mode:0o700})
    const tmp=file+'.'+randomUUID()+'.tmp'
    try{
      writeFileSync(tmp,this.cipher.encryptString(JSON.stringify(items)),{mode:0o600})
      renameSync(tmp,file)
    } finally {rmSync(tmp,{force:true})}
  }
  list(){return this.load(this.file()).map(present)}
  resolve(slug:string) {
    const owner=this.file()
    for(const p of this.load(owner)) {
      if(!p.enabled) continue
      const model=p.models.find(m=>modelSlug(p.id,m.id)===slug)
      if(model) return {provider:new CompatibleProvider(p,model.id,async data=>{
        if(!this.upload || this.file()!==owner) return
        const latest=this.load(owner).find(item=>item.id===p.id)
        if(latest?.syncUsage && latest.enabled && latest.baseURL===p.baseURL) await this.upload(data)
      }),model:model.id,context:model.context,id:p.id}
    }
    throw new Error('The selected endpoint or model is unavailable. Choose a different model in Providers.')
  }
  async change(action:string,input:ProviderInput & {enabled?:boolean}){
    const file=this.file()
    const items=this.load(file)
    const existing=items.find(p=>p.id===input.id)
    if(action==='save'){
      if(!!existing!==!!input.editing) throw new Error(existing?'This instance ID is already in use.':'This provider was removed.')
      if(!existing && items.length>=32) throw new Error('Up to 32 providers can be configured on this device.')
      const p=validate(input,existing)
      if(p.discover) p.models=await discover(p)
      this.replace(file,items,p)
      return present(p)
    }
    if(!existing) throw new Error('Provider not found.')
    if(action==='remove') {this.save(file,items.filter(p=>p!==existing));return}
    if(action==='toggle' && typeof input.enabled==='boolean') {
      const next={...existing,enabled:input.enabled}
      this.replace(file,items,next)
      return present(next)
    }
    if(action==='refresh') {
      if(!existing.discover) return present(existing)
      const models=await discover(existing)
      const next={...existing,models}
      this.replace(file,items,next)
      return present(next)
    }
    throw new Error('Unknown provider action.')
  }
  private replace(file:string,original:Connection[],next:Connection){
    if(file!==this.file() || JSON.stringify(this.load(file))!==JSON.stringify(original)) throw new Error('Provider settings changed. Try again.')
    const idx=original.findIndex(p=>p.id===next.id)
    const updated=original.slice()
    if(idx===-1) updated.push(next)
    else updated[idx]=next
    this.save(file,updated)
  }
}
