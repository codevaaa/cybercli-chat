import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import path from 'node:path'
import type { McpCommand, McpResult } from '../shared/mcp'
import { runMcp } from './mcpClient'

type Connection = {id:string; url:string; enabled:boolean; token:string}
interface Cipher {
  isEncryptionAvailable():boolean
  getSelectedStorageBackend?():string
  encryptString(plain:string):Buffer
  decryptString(encrypted:Buffer):string
}

function endpoint(input:string) {
  const invalid = new Error('Use an HTTPS server name and path without credentials, query or fragment.')
  if (typeof input!=='string' || input.length>500 || !/^https:\/\/[a-z\d.-]+(:\d+)?(\/[a-z\d._~/-]*)?$/i.test(input)) throw invalid
  let url:URL
  try { url=new URL(input) } catch { throw invalid }
  if (isIP(url.hostname) || !url.hostname.includes('.') || /\.(localhost|local|internal|\d+)$/i.test(url.hostname) || url.hostname.endsWith('.')) throw invalid
  return url.href
}

function parameters(args:string) {
  const invalid = new Error('Enter a JSON object of up to 2,000 characters.')
  if (typeof args!=='string' || args.length>2000) throw invalid
  let data
  try { data=JSON.parse(args) } catch { throw invalid }
  if (!data || typeof data!=='object' || Array.isArray(data) || /[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(JSON.stringify(data))) throw invalid
  return data as Record<string,unknown>
}

export class McpRegistry {
  private discovered = new Map<string,Set<string>>()
  private active?:{key:string; controller:AbortController}
  constructor(private root:string, private cipher:Cipher, private account:()=>string|null, private send=fetch) {}
  private file() {
    const id=this.account()
    if (!id) throw new Error('Sign in to manage connectors.')
    if (!this.cipher.isEncryptionAvailable() || (process.platform==='linux' && this.cipher.getSelectedStorageBackend?.()==='basic_text')) throw new Error('Secure storage is unavailable.')
    return path.join(this.root,createHash('sha256').update(id).digest('hex')+'.bin')
  }
  private load(file:string):Connection[] {
    if (!existsSync(file)) return []
    try { return JSON.parse(this.cipher.decryptString(readFileSync(file))) }
    catch { throw new Error('Could not unlock MCP servers.') }
  }
  private save(file:string, items:Connection[]) {
    const tmp=file+'.'+randomUUID()+'.tmp'
    try {
      mkdirSync(this.root,{recursive:true,mode:0o700})
      writeFileSync(tmp,this.cipher.encryptString(JSON.stringify(items)),{mode:0o600})
      renameSync(tmp,file)
    } catch { throw new Error('Could not save MCP servers.') }
    finally { rmSync(tmp,{force:true}) }
  }
  async dispatch(cmd:McpCommand, approve:(detail:string)=>Promise<boolean>):Promise<McpResult> {
    const file=this.file()
    const items=this.load(file)
    const list=()=>items.map(({token,...item})=>({...item,authenticated:!!token}))
    if (cmd?.type==='list') return {servers:list()}
    if (!cmd || typeof cmd.id!=='string' || !/^[\w-]{1,48}$/.test(cmd.id)) throw new Error('Use letters, digits, underscores or hyphens for the ID.')
    const key=file+':'+cmd.id
    const server=items.find(s=>s.id===cmd.id)
    if (cmd.type==='add') {
      if (server || items.length>=24) throw new Error('Use a unique ID. You can save up to 24 servers.')
      if (typeof cmd.token!=='string' || cmd.token.length>4096 || /[^\x21-\x7e]/.test(cmd.token)) throw new Error('Check the bearer token.')
      items.push({id:cmd.id,url:endpoint(cmd.url),token:cmd.token,enabled:false})
      this.save(file,items)
      return {servers:list()}
    }
    if (!server) throw new Error('Choose an installed server.')
    if (cmd.type==='toggle' || cmd.type==='remove' || cmd.type==='cancel') {
      if (this.active?.key===key) this.active.controller.abort()
      if (cmd.type==='cancel') return {servers:list()}
      this.discovered.delete(key)
      if (cmd.type==='remove') items.splice(items.indexOf(server),1)
      else if (cmd.type==='toggle') server.enabled=cmd.enabled===true
      this.save(file,items)
      return {servers:list()}
    }
    if (!server.enabled || (cmd.type!=='tools' && cmd.type!=='call')) throw new Error('Enable this server to use tools.')
    if (this.active) throw new Error('Finish the current MCP request first.')
    if (cmd.type==='call' && !this.discovered.get(key)?.has(cmd.tool)) throw new Error('Discover this tool first.')
    const call=cmd.type==='call' ? {name:cmd.tool,arguments:parameters(cmd.args)} : undefined
    const controller=new AbortController()
    this.active={key,controller}
    const check=()=>{
      controller.signal.throwIfAborted()
      if (this.file()!==file) throw new Error('Account changed. Reopen MCP servers.')
    }
    try {
      const detail=[server.url,server.token?'Includes the saved bearer token.':'No authentication.',
        call ? 'Run '+call.name+'. This may change external data.' : 'List available tools.',
        call ? JSON.stringify(call.arguments) : ''].join('\n\n')
      if (!await approve(detail)) throw new Error('Permission declined.')
      check()
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)])
      const result=await runMcp(server,call,signal,check,this.send)
      check()
      if (result.tools) this.discovered.set(key,new Set(result.tools.map(t=>t.name)))
      return {servers:this.load(file).map(({token,...item})=>({...item,authenticated:!!token})),...result}
    } finally { this.active=undefined }
  }
}
