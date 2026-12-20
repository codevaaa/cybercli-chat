import { chatPath, discoveryPath } from '../shared/endpointPaths.js'
import {randomUUID} from 'node:crypto'
import type {ChatChunk, ChatRequest, LLMProvider} from '../../../../cybercoder/packages/providers/src/types.js'
import type {Endpoint} from '../shared/providers.js'

export type Connection = Omit<Endpoint,'hasKey'> & {apiKey:string}
export type UsageReport={eventId:string;provider:string;model:string;inputTokens:number;outputTokens:number}

class UnsupportedUsage extends Error {}
class EndpointFailure extends Error {}

async function failureHint(response: Response, discovery: boolean, requestedUsage: boolean) {
  const status = response.status
  if (discovery && [404,405,501].includes(status)) return 'Enter model IDs manually to skip discovery, or check the catalog URL.'
  if (status === 401) return 'The endpoint rejected authentication. Check the saved key for this provider.'
  if (status === 403) return 'Access denied. Check the project, key permissions and model access.'
  if (status === 402) return 'Check your provider balance and billing settings.'
  if (status === 429) return 'Rate or quota limit reached. Check the provider allowance before retrying.'
  if (status === 408 || status === 504) return 'Provider timeout. Check status before retrying.'
  if (status >= 500) return 'The provider service failed. Retry later or choose another provider.'
  if (!discovery && [400,404,422].includes(status) && response.body) {
    try {
      let data = ''
      for await (const part of chunks(response,16384)) data += part
      const payload = JSON.parse(data)
      if (requestedUsage && [400,422].includes(status) && rejectsUsage(payload)) throw new UnsupportedUsage()
      const detail = payload?.error
      if (['model_not_found','unknown_model','invalid_model'].includes(detail?.code) || detail?.param === 'model') {
        return 'Check the full model ID and whether your account can use it.'
      }
    } catch (error) { if (error instanceof UnsupportedUsage) throw error }
  }
  if (status === 404) return 'Check the chat request path and model ID in provider settings.'
  if (response.ok) return 'The provider returned no response body.'
  return 'Check the request format and model capabilities.'
}

function rejectsUsage(data: any) {
    const error=data?.error
    if(/^stream_options(?:\.include_usage)?$/.test(error?.param) &&
      ['unsupported_parameter','unknown_parameter','unrecognized_parameter'].includes(error.code)) return true
    if(Array.isArray(data?.detail) && data.detail.some((issue:any)=>
      issue?.type==='extra_forbidden' && Array.isArray(issue.loc) && issue.loc.includes('stream_options'))) return true
    const message=typeof error==='string'?error:error?.message
    return typeof message==='string' && /\bstream_options\b/i.test(message) &&
      /unsupported|not supported|does not support|unknown (?:field|parameter)|unrecognized|unexpected keyword|not permitted/i.test(message)
}

async function connect(p:Connection, path:string, request:RequestInit, requestedUsage=false) {
  let response:Response
  try {
    response = await fetch(p.baseURL+'/'+path,{
      ...request, redirect:'error',
      headers:{'Content-Type':'application/json',...(p.apiKey?{Authorization:'Bearer '+p.apiKey}:{})}
    })
  } catch {
    throw new Error(request.signal?.aborted?'Provider request stopped.':'Cannot reach the endpoint. Check its base URL and network connection.')
  }
  if(!response.ok || !response.body) {
    const discovery = path !== chatPath
    const hint = await failureHint(response, discovery, requestedUsage)
    await response.body?.cancel().catch(()=>{})
    throw new EndpointFailure((discovery ? 'Model discovery' : 'Endpoint') + ' returned HTTP ' + response.status + '. ' + hint)
  }
  return response
}

async function *chunks(response:Response, max:number) {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  try {
    while(true) {
      const {done,value}=await reader.read()
      if(done) break
      bytes+=value.byteLength
      if(bytes>max) throw new Error('Provider response exceeds the size limit.')
      yield decoder.decode(value,{stream:true})
    }
    yield decoder.decode()
  } finally {
    await reader.cancel().catch(()=>{})
    reader.releaseLock()
  }
}

export async function discover(p:Connection) {
  // This service publishes its model catalog separately from authenticated chat.
  const path = discoveryPath(p.baseURL)
  const publicCatalog = path === 'agent/models'
  const response=await connect(publicCatalog?{...p,apiKey:''}:p,path,{signal:AbortSignal.timeout(12000)})
  let data=''
  for await(const part of chunks(response,2*1024*1024)) data+=part
  let models:unknown
  try { models=JSON.parse(data)?.[publicCatalog?'models':'data'] } catch {}
  if(!Array.isArray(models)) throw new Error('The endpoint did not return a model list. Enter model IDs manually.')
  const result = new Map<string,number>()
  for(const item of models) {
    if(typeof item?.id!=='string' || !/^[a-zA-Z0-9_.-][a-zA-Z0-9_./:+@-]{0,159}$/.test(item.id)) continue
    const size=item.context_length ?? item.context_window
    result.set(item.id,Number.isInteger(size) && size>=512 && size<=10000000 ? size : 128000)
    if(result.size===250) break
  }
  if(!result.size) throw new Error('No supported models found. Enter model IDs manually.')
  return Array.from(result,([id,context])=>({id,context}))
}

async function *frames(response:Response) {
  let pending=''
  const json = response.headers.get('content-type')?.includes('application/json')
  for await(const part of chunks(response,8*1024*1024)){
    pending+=part
    if (json) continue
    const lines = pending.split(/\r?\n/)
    pending=lines.pop()!
    for (const line of lines) {
      if(!line.startsWith('data:')) continue
      const payload=line.slice(5).trim()
      if(payload==='[DONE]') return
      if(payload) yield JSON.parse(payload)
    }
  }
  const last = pending.trim().replace(/^data:\s*/,'')
  if(last && last!=='[DONE]') yield JSON.parse(last)
}

/** An explicitly selected endpoint gets only its own key. No Codeva credentials
 * or implicit retries on a different provider. Tools use the normal approval loop. */
export class CompatibleProvider implements LLMProvider {
  readonly info
  private usageRejected=false
  constructor(private connection:Connection, private model:string,private report?:(data:UsageReport)=>Promise<void>) {
    this.info={id:'openai' as const,displayName:connection.name,requiresNetwork:true,ready:true}
  }
  async listModels() {return this.connection.models.map(m=>m.id)}
  async *chat(req:ChatRequest):AsyncGenerator<ChatChunk> {
    const guidance = req.tools?.length ? [
      'Only report work actually completed by available tools. Never claim to have searched, opened a page, or checked its availability without a result. For in-app browsing suggest /browse followed by a URL, or /search followed by a query. Do not substitute shell commands for in-app browsing.',
      process.platform === 'win32' ? "The shell is Windows PowerShell. Use native cmdlets such as Select-Object -First, no Unix pipelines or Bash aliases. Set $ErrorActionPreference = 'Stop' and check native exit codes." : ''
    ].join(' ') : ''
    const system = [req.systemPrompt,guidance].filter(Boolean).join('\n')
    const messages=[
      ...(system?[{role:'system',content:system}]:[]),
      ...req.messages.map(m=>({
        role:m.role,content:m.images?.length ? [{type:'text',text:m.content},...m.images.map(url=>({type:'image_url',image_url:{url}}))] : m.content,
        ...(m.toolCallId?{tool_call_id:m.toolCallId}:{}),
        ...(m.toolCalls?.length?{tool_calls:m.toolCalls.map(t=>({id:t.id,type:'function',function:{name:t.name,arguments:JSON.stringify(t.input)}}))}:{})
      }))
    ]
    const tools=req.tools?.map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.inputSchema}}))
    const calls=new Map<number,{id:string;name:string;args:string}>()
    const timeout=AbortSignal.timeout(180000)
    const signal=req.signal ? AbortSignal.any([timeout,req.signal]) : timeout
    let finish='',hasText=false
    let counts:Pick<UsageReport,'inputTokens'|'outputTokens'>|undefined
    try {
      const send=(includeUsage:boolean)=>connect(this.connection,chatPath,{
        method:'POST',signal,body:JSON.stringify({model:this.model,messages,stream:true,
          ...(includeUsage?{stream_options:{include_usage:true}}:{}),
          ...(tools?.length?{tools}:{}),...(req.maxTokens?{max_tokens:req.maxTokens}:{}),
          ...(req.temperature!=null ? {temperature:req.temperature}:{})
        })
      },includeUsage)
      const response=await send(!!this.connection.syncUsage && !this.usageRejected).catch(error=>{
        if(!(error instanceof UnsupportedUsage) || signal.aborted) throw error
        this.usageRejected=true
        return send(false)
      })
      for await(const event of frames(response)){
        if (event.error) throw new Error()
        const usage=event.usage
        if(usage && [usage.prompt_tokens,usage.completion_tokens].every(n=>Number.isSafeInteger(n) && n>=0)) {
          counts={inputTokens:usage.prompt_tokens,outputTokens:usage.completion_tokens}
        }
        const choice=event.choices?.[0]
        if(!choice) continue
        if(choice.finish_reason) finish=choice.finish_reason
        const delta=choice.delta??choice.message
        if(typeof delta?.content==='string' && delta.content.length) {hasText=true;yield {type:'text',text:delta.content}}
        for(const [index,fragment] of (delta?.tool_calls??[]).entries()){
          const key=fragment.index??index
          if(!Number.isInteger(key)||key<0||key>=32) throw new Error()
          const call=calls.get(key)??{id:'',name:'',args:''}
          call.id+=fragment.id??''
          call.name+=fragment.function?.name??''
          call.args+=fragment.function?.arguments??''
          if(call.name.length>128||call.args.length>512000||call.id.length>256) throw new Error()
          calls.set(key,call)
        }
      }
      if(signal.aborted || (!calls.size && !hasText) || !['length','stop','tool_calls'].includes(finish)) throw new Error()
      if(counts){
        if(this.connection.syncUsage && this.report){
          void this.report({eventId:randomUUID(),provider:this.connection.id,model:this.model,...counts}).catch(()=>{})
        }
        yield {type:'usage',...counts}
      }
      if(finish==='length') {yield {type:'done',reason:'max_tokens'};return}
      const validated=Array.from(calls.values(),call=>{
        const input=JSON.parse(call.args || '{}')
        if(!tools?.some(t=>t.function.name===call.name) || !input || typeof input!=='object'||Array.isArray(input)) throw new Error()
        return {id:call.id||randomUUID(),name:call.name,input}
      })
      if(finish==='tool_calls' && !validated.length) throw new Error()
      for(const toolCall of validated) yield {type:'tool_call',toolCall}
      yield {type:'done',reason:calls.size?'tool_use':'end_turn'}
    } catch(e) {
      // Provider errors may echo prompts or secrets. Only return our local diagnostics.
      const status=e instanceof EndpointFailure ? e.message : ''
      yield {type:'done',reason:'error',error:hasText?'The provider stopped before the reply was complete. Review the partial reply before continuing.':signal.aborted?'Endpoint timed out or was cancelled.':status||'The endpoint did not return a complete Chat Completions response. Check the model and its tool support.'}
    }
  }
}
