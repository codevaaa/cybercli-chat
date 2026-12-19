import {endpointPreview} from '../shared/endpointPaths.js'
import {afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,readdirSync,readFileSync,rmSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {ProviderStore,normalizedBase} from './providerStore.js'
import {parseModels, isEndpoint} from '../shared/providers.js'

let root=''
const input={id:'local',name:'My model',accent:'#9362f5',baseURL:'http://localhost:8080/v1/',apiKey:'test-demo',models:'a,b=80000'}
let user:string|null
function setup(upload?:(data:unknown)=>Promise<unknown>){
  root=mkdtempSync(path.join(os.tmpdir(),'codic-providers-'))
  user='a'
  const cipher={
    isEncryptionAvailable:()=>true,
    encryptString:(s:string)=>Buffer.from(s).reverse(),
    decryptString:(b:Buffer)=>b.reverse().toString()
  }
  return new ProviderStore(root,cipher,()=>user,upload)
}
it('reports only final counts with current account consent, independently of chat success',async()=>{
  const upload=vi.fn().mockRejectedValue(new Error('offline'))
  const store=setup(upload)
  const request=vi.fn(async()=>Response.json({
    choices:[{message:{content:'done'},finish_reason:'stop'}],usage:{prompt_tokens:16,completion_tokens:2}
  }))
  vi.stubGlobal('fetch',request)
  await store.change('save',input)
  const run=async(provider:ReturnType<ProviderStore['resolve']>['provider'])=>{
    const chunks=[]
    for await(const chunk of provider.chat({model:'a',messages:[{role:'user',content:'Private text'}]})) chunks.push(chunk)
    expect(chunks.at(-1)).toEqual({type:'done',reason:'end_turn'})
  }
  const resolve=()=>store.resolve('endpoint:local:a').provider
  await run(resolve())
  expect(upload).not.toHaveBeenCalled()
  await store.change('save',{...input,editing:true,syncUsage:true})
  const provider=resolve()
  await run(provider)
  expect(upload).toHaveBeenCalledWith({eventId:expect.any(String),provider:'local',model:'a',inputTokens:16,outputTokens:2})
  user='b'
  await run(provider)
  user='a'
  await store.change('save',{...input,editing:true,syncUsage:false})
  await run(provider)
  expect(upload).toHaveBeenCalledTimes(1)
})
it.each([
  [400,{error:{param:'stream_options',code:'unsupported_parameter'}}],
  [400,{error:{message:'Unknown field stream_options'}}],
  [422,{detail:[{type:'extra_forbidden',loc:['body','stream_options']}]}]
] as const)('keeps direct chat working after explicit usage rejection %i',async(status,error)=>{
  const upload=vi.fn()
  const store=setup(upload)
  await store.change('save',{...input,syncUsage:true})
  const provider=store.resolve('endpoint:local:a').provider
  const request=vi.fn().mockResolvedValueOnce(Response.json(error,{status})).mockImplementation(async()=>
    Response.json({choices:[{message:{content:'ok'},finish_reason:'stop'}]}))
  vi.stubGlobal('fetch',request)
  for(let i=0;i<2;i++){
    const output=[]
    for await(const chunk of provider.chat({model:'a',messages:[{role:'user',content:'Hi'}]})) output.push(chunk)
    expect(output).toEqual([{type:'text',text:'ok'},{type:'done',reason:'end_turn'}])
  }
  expect(request).toHaveBeenCalledTimes(3)
  const [first,second,third]=request.mock.calls.map(([,options])=>JSON.parse(options.body))
  expect(first).toEqual({...second,stream_options:{include_usage:true}})
  expect(second.stream_options).toBeUndefined()
  expect(third).toEqual(second)
  expect(upload).not.toHaveBeenCalled()
})
it.each([400,401,422,429,500])('does not replay unrelated HTTP %i errors or surface provider data',async status=>{
  const store=setup()
  await store.change('save',{...input,syncUsage:true})
  const request=vi.fn(async()=>Response.json({error:{message:'private details, unsupported model'}},{status}))
  vi.stubGlobal('fetch',request)
  const provider=store.resolve('endpoint:local:a').provider
  const output=await provider.chat({model:'a',messages:[]}).next()
  expect(output.value).toMatchObject({reason:'error',error:expect.stringContaining('HTTP '+status)})
  expect(JSON.stringify(output.value)).not.toContain('private details')
  expect(request).toHaveBeenCalledTimes(1)
})
afterEach(()=>{
  if(root) rmSync(root,{recursive:true,force:true})
  root=''
  vi.unstubAllGlobals()
})
it('separates accounts, preserves a key on rename and refuses to transfer it to another service',async()=>{
  const store=setup()
  const endpoint=await store.change('save',input)
  expect(endpoint).toMatchObject({hasKey:true,models:[{id:'a',context:128000},{id:'b',context:80000}]})
  expect(JSON.stringify(endpoint)).not.toContain(input.apiKey)
  expect(readFileSync(path.join(root,readdirSync(root)[0]),'utf8')).not.toContain(input.apiKey)
  await expect(store.change('save',input)).rejects.toThrow('already')
  const next={...input,editing:true,name:'Example',apiKey:undefined}
  await store.change('save',next)
  await expect(store.change('save',{...next,baseURL:'https://example.test'})).rejects.toThrow('new key')
  expect(store.list()[0]).toMatchObject({hasKey:true,name:'Example'})
  user='b'
  expect(store.list()).toEqual([])
  user=null
  expect(()=>store.list()).toThrow('Sign in')
  user='a'
  expect(store.resolve('endpoint:local:b').context).toBe(80000)
  await store.change('toggle',{...input,enabled:false})
  expect(()=>store.resolve('endpoint:local:b')).toThrow('unavailable')
  await store.change('remove',input)
  expect(store.list()).toEqual([])
})
it('filters model discovery and preserves concurrent edits',async()=>{
  const store=setup()
  const request=vi.fn().mockResolvedValueOnce(Response.json({data:[{id:'a',context_window:5000},{id:'b'},{id:' '},{}]}))
  vi.stubGlobal('fetch',request)
  await store.change('save',{...input,models:''})
  expect(request.mock.calls[0][0]).toBe('http://localhost:8080/v1/models')
  expect(store.list()[0].models).toEqual([{id:'a',context:5000},{id:'b',context:128000}])
  request.mockResolvedValueOnce(Response.json({data:[{id:'c'}]}))
  const pending=store.change('refresh',input)
  await store.change('remove',input)
  await expect(pending).rejects.toThrow('changed')
  expect(store.list()).toEqual([])
})
it('handles chunked tool arguments and usage, with no automatic retries',async()=>{
  const store=setup()
  await store.change('save',input)
  const request=vi.fn().mockResolvedValueOnce(new Response([
    {choices:[{delta:{tool_calls:[{index:0,id:'x',function:{name:'read_file',arguments:'{"path":'}}]}}]},
    {choices:[{delta:{tool_calls:[{index:0,function:{arguments:'"abc"}'}}]},finish_reason:'tool_calls'}]},
    {usage:{prompt_tokens:5,completion_tokens:8},choices:[]}
  ].map(x=>'data: '+JSON.stringify(x)+'\r\n\r\n').join('')+'data: [DONE]\n\n'))
  vi.stubGlobal('fetch',request)
  const provider=store.resolve('endpoint:local:a').provider
  const chunks=[]
  for await(const chunk of provider.chat({messages:[],model:'a',tools:[{name:'read_file',description:'Read',inputSchema:{type:'object'}}]})) chunks.push(chunk)
  expect(chunks).toEqual([{type:'usage',inputTokens:5,outputTokens:8},{type:'tool_call',toolCall:{id:'x',name:'read_file',input:{path:'abc'}}},{type:'done',reason:'tool_use'}])
  expect(request.mock.calls[0][1]).toMatchObject({redirect:'error',headers:{Authorization:'Bearer test-demo'}})
  request.mockResolvedValueOnce(new Response('test-demo',{status:401}))
  const result=await provider.chat({messages:[],model:'a'}).next()
  expect(result.value).toMatchObject({reason:'error',error:expect.stringContaining('401')})
  expect(JSON.stringify(result.value)).not.toContain(input.apiKey)
  expect(request).toHaveBeenCalledTimes(2)
})
it('rejects invalid URLs and model lists',()=>{
  expect(isEndpoint('endpoint:local:b')).toBe(true)
  expect(isEndpoint(null)).toBe(false)
  for(const url of ['not a URL','http://example.test','https://example.test?key=1','https://test@example.test']) expect(()=>normalizedBase(url)).toThrow()
  for(const models of ['a,a','a=5','a=','a=b=c','a,']) expect(()=>parseModels(models)).toThrow()
})
it('supports keyless JSON replies with images and preceding tool results',async()=>{
  const store=setup()
  await store.change('save',{...input,apiKey:undefined})
  const provider=store.resolve('endpoint:local:b').provider
  expect(await provider.listModels()).toEqual(['a','b'])
  const request=vi.fn().mockResolvedValueOnce(Response.json({choices:[{message:{content:'Hello'},finish_reason:'stop'}]}))
  vi.stubGlobal('fetch',request)
  const messages=[]
  for await(const chunk of provider.chat({model:'b',systemPrompt:'Read',temperature:0,maxTokens:256,messages:[
    {role:'user',content:'Check',images:['data:image/png;base64,AAA=']},
    {role:'assistant',content:'',toolCalls:[{id:'1',name:'read_file',input:{path:'demo'}}]},
    {role:'tool',toolCallId:'1',content:'Ready'}
  ]})) messages.push(chunk)
  expect(messages).toEqual([{type:'text',text:'Hello'},{type:'done',reason:'end_turn'}])
  const sent=request.mock.calls[0][1]
  expect(sent.headers.Authorization).toBeUndefined()
  expect(JSON.parse(sent.body).messages.at(-1).tool_call_id).toBe('1')
})
it('returns clear errors on interrupted requests and refuses unrecognized tool calls',async()=>{
  const store=setup()
  await store.change('save',input)
  const provider=store.resolve('endpoint:local:b').provider
  const request=vi.fn().mockRejectedValueOnce(new Error('closed')).mockResolvedValueOnce(Response.json({
    choices:[{message:{tool_calls:[{function:{name:'missing',arguments:'{}'}}]},finish_reason:'tool_calls'}]
  }))
  vi.stubGlobal('fetch',request)
  const first=await provider.chat({messages:[],model:'b',signal:AbortSignal.abort()}).next()
  expect(first.value).toMatchObject({type:'done',reason:'error',error:expect.stringContaining('cancelled')})
  const second=await provider.chat({messages:[],model:'b'}).next()
  expect(second.value).toMatchObject({type:'done',reason:'error'})
})

it('discovers the public CanTrustAI catalog without credentials and uses the qualified ID in chat',async()=>{
  const store=setup()
  const request=vi.fn().mockResolvedValueOnce(Response.json({models:[{id:'z-ai/glm-5.3-flash'}]}))
    .mockResolvedValueOnce(Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}]}))
  vi.stubGlobal('fetch',request)
  const baseURL='https://api.cantrustai.xyz/v1'
  const saved=await store.change('save',{...input,baseURL:baseURL+'/',models:''})
  expect(saved?.models[0].id).toBe('z-ai/glm-5.3-flash')
  expect(request.mock.calls[0][0]).toBe(baseURL+'/agent/models')
  expect(request.mock.calls[0][1].headers.Authorization).toBeUndefined()
  const {provider}=store.resolve('endpoint:local:z-ai/glm-5.3-flash')
  const chunks=[]
  for await(const chunk of provider.chat({model:'z-ai/glm-5.3-flash',messages:[{role:'user',content:'Test'}]})) chunks.push(chunk)
  expect(chunks.at(-1)).toMatchObject({reason:'end_turn'})
  expect(request.mock.calls[1][0]).toBe(baseURL+'/chat/completions')
  expect(request.mock.calls[1][1].headers.Authorization).toBe('Bearer '+input.apiKey)
  expect(JSON.parse(request.mock.calls[1][1].body).model).toBe('z-ai/glm-5.3-flash')
})
it('lets users skip unavailable discovery on manual endpoints',async()=>{
  const store=setup()
  const request=vi.fn().mockResolvedValueOnce(new Response(null,{status:404}))
  vi.stubGlobal('fetch',request)
  await expect(store.change('save',{...input,models:''})).rejects.toThrow(/manually/)
  await store.change('save',input)
  await store.change('refresh',input)
  expect(request).toHaveBeenCalledTimes(1)
})

it('previews exactly the discovery and chat routes without query or credential data', () => {
  expect(endpointPreview('https://proxy.test/customer/api/v1/v1///')).toEqual({
    base:'https://proxy.test/customer/api/v1',
    models:'https://proxy.test/customer/api/v1/models',
    chat:'https://proxy.test/customer/api/v1/chat/completions',
    publicCatalog:false,
  })
  expect(endpointPreview('https://api.cantrustai.xyz/v1/')?.models).toBe('https://api.cantrustai.xyz/v1/agent/models')
  expect(endpointPreview('https://proxy.test/v1/team/v1')?.chat).toBe('https://proxy.test/v1/team/v1/chat/completions')
  for (const value of ['https://user:pass@proxy.test','https://proxy.test/v1?key=test','https://proxy.test/v1#test','https://proxy.test/v1/chat/completions','https://proxy.test/v1/models']) {
    expect(endpointPreview(value)).toBeNull()
  }
})
it.each([
  [401,'authentication'],[403,'permissions'],[402,'balance'],[429,'quota'],[504,'timeout'],[404,'model ID'],[500,'service failed'],
] as const)('returns actionable HTTP %i diagnostics without leaking the upstream payload',async (status,hint)=>{
  const store=setup()
  await store.change('save',input)
  const request=vi.fn(async()=>Response.json({error:{message:'secret data',code:'model_not_found'}},{status}))
  vi.stubGlobal('fetch',request)
  const provider=store.resolve('endpoint:local:a').provider
  const result=await provider.chat({model:'a',messages:[]}).next()
  expect(result.value).toMatchObject({reason:'error',error:expect.stringContaining(hint)})
  expect(JSON.stringify(result.value)).not.toContain('secret data')
  expect(request).toHaveBeenCalledTimes(1)
})

it('preserves partial text without replaying an incomplete stream or dispatching its pending tool',async()=>{
  const store=setup()
  await store.change('save',input)
  const provider=store.resolve('endpoint:local:b').provider
  const delta={content:'Partial output',tool_calls:[{index:0,function:{name:'read_file',arguments:'{}'}}]}
  const fetcher=vi.fn(async()=>new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\n'))
  vi.stubGlobal('fetch',fetcher)
  const chunks=[]
  for await (const chunk of provider.chat({model:'b',messages:[]})) chunks.push(chunk)
  expect(chunks).toEqual([{type:'text',text:'Partial output'},{type:'done',reason:'error',error:expect.stringContaining('partial reply')}])
  expect(fetcher).toHaveBeenCalledOnce()
})
