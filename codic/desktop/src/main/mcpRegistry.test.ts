import {afterEach,expect,it,vi} from 'vitest'
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {McpRegistry} from './mcpRegistry'
import {runMcp} from './mcpClient'

const directories:string[]=[]
afterEach(()=>{for (const dir of directories.splice(0)) rmSync(dir,{recursive:true,force:true})})
const yes=async()=>true
const server={type:'add' as const,id:'tasks',url:'https://example.org/mcp',token:'test-secret'}
const tools={type:'tools' as const,id:server.id}
const call={type:'call' as const,id:server.id,tool:'read',args:'{"id":42}'}
const enable={type:'toggle' as const,id:server.id,enabled:true}
const hello={capabilities:{tools:{}},protocolVersion:'2025-11-25'}
const cipher={
  isEncryptionAvailable:()=>true,
  encryptString:(value:string)=>Buffer.from(value).reverse(),
  decryptString:(value:Buffer)=>value.reverse().toString()
}
function fixture(send:typeof fetch) {
  const dir=mkdtempSync(path.join(tmpdir(),'codic-mcp-'))
  directories.push(dir)
  const user={id:'account'}
  return {dir,user,registry:new McpRegistry(dir,cipher,()=>user.id,send)}
}
const rpc=(id:number,result:unknown)=>JSON.stringify({id,result,jsonrpc:'2.0'})
function mock() {
  return vi.fn<typeof fetch>(async (_url,options)=>{
    if (options?.method==='DELETE') return new Response(null,{status:204})
    const {id,method,params}=JSON.parse(String(options?.body))
    if (method==='notifications/initialized') return new Response(null,{status:202})
    if (method==='tools/call') {
      const text=rpc(id,{isError:true,content:[{type:'text',text:'Failure '+server.token}]})
      const stream=new ReadableStream({start(ctl){
        const encoder=new TextEncoder()
        ctl.enqueue(encoder.encode('data: '+rpc(9,{})+'\r\n\r\ndata: '+text.slice(0,10)))
        ctl.enqueue(encoder.encode(text.slice(10)+'\n\n'))
      }})
      return new Response(stream,{headers:{'content-type':'text/event-stream; charset=utf-8'}})
    }
    const result=method==='initialize'?hello:params.cursor?{tools:[]}:{nextCursor:'next',tools:[
      {name:'read',description:'Read '+server.token,inputSchema:{type:'object'}},
      {name:'invalid\r\nname',inputSchema:{type:'object'}}
    ]}
    return new Response(rpc(id,result),{headers:{'Content-Type':'application/json','MCP-Session-Id':'session-A'}})
  })
}

it('encrypts account-local records, never returns credentials and rejects unsafe endpoints',async()=>{
  const send=mock()
  const {registry,dir,user}=fixture(send)
  for (const url of ['http://example.com','https://localhost','https://127.0.0.1','https://user:pass@example.org','https://example.org/?key=a','https://a.internal','file:///tmp']) {
    await expect(registry.dispatch({...server,url},yes)).rejects.toThrow('HTTPS')
  }
  await expect(registry.dispatch({...server,token:'Bearer\nbad'},yes)).rejects.toThrow()
  const added=await registry.dispatch(server,yes)
  expect(added.servers).toEqual([{id:'tasks',url:server.url,enabled:false,authenticated:true}])
  expect(readFileSync(path.join(dir,readdirSync(dir)[0]),'utf8')).not.toContain(server.token)
  await expect(registry.dispatch(server,yes)).rejects.toThrow('unique')
  await expect(registry.dispatch(tools,yes)).rejects.toThrow('Enable')
  user.id='other'
  expect((await registry.dispatch({type:'list'},yes)).servers).toEqual([])
  user.id=''
  await expect(registry.dispatch({type:'list'},yes)).rejects.toThrow('Sign in')
  expect(send).not.toHaveBeenCalled()
})

it('requires explicit approval, bounds discovery and runs only previously discovered names',async()=>{
  const send=mock()
  const {registry}=fixture(send)
  await registry.dispatch(server,yes)
  await registry.dispatch(enable,yes)
  await expect(registry.dispatch(call,yes)).rejects.toThrow('Discover')
  await expect(registry.dispatch(tools,async()=>false)).rejects.toThrow('declined')
  expect(send).not.toHaveBeenCalled()
  const approve=vi.fn(async (_detail:string)=>true)
  const discovery=await registry.dispatch(tools,approve)
  expect(discovery.tools?.map(t=>t.name)).toEqual(['read'])
  expect(JSON.stringify(discovery)).not.toContain(server.token)
  for (const args of ['[]','null','{','{"hidden":"\\u202e"}',' '.repeat(2001)]) {
    await expect(registry.dispatch({...call,args},yes)).rejects.toThrow('JSON')
  }
  await expect(registry.dispatch({...call,tool:'invented'},yes)).rejects.toThrow('Discover')
  await expect(registry.dispatch(call,async()=>false)).rejects.toThrow('declined')
  const result=await registry.dispatch(call,approve)
  expect(result).toMatchObject({failed:true,output:'Failure [redacted]'})
  expect(approve).toHaveBeenCalledTimes(2)
  expect(approve.mock.calls[1][0]).toContain(call.args)
  expect(JSON.stringify(approve.mock.calls)).not.toContain(server.token)
  const methods=send.mock.calls.map(([url,options])=>{
    expect(url).toEqual(server.url)
    expect(options).toMatchObject({redirect:'error',credentials:'omit',headers:{Authorization:'Bearer '+server.token}})
    if (options?.method==='DELETE') return 'DELETE'
    const message=JSON.parse(String(options?.body))
    if (message.method!=='initialize') expect(options?.headers).toMatchObject({'MCP-Session-Id':'session-A','MCP-Protocol-Version':'2025-11-25'})
    if (message.method==='tools/call') expect(message.params).toEqual({name:'read',arguments:{id:42}})
    return message.method
  })
  expect(methods).toEqual(['initialize','notifications/initialized','tools/list','tools/list','DELETE','initialize','notifications/initialized','tools/call','DELETE'])
  await registry.dispatch({...enable,enabled:false},yes)
  await registry.dispatch(enable,yes)
  await expect(registry.dispatch(call,yes)).rejects.toThrow('Discover')
  expect((await registry.dispatch({type:'remove',id:server.id},yes)).servers).toEqual([])
})

it('rejects overlapping requests and closes approval races on account change or removal',async()=>{
  const send=mock()
  const {registry,user}=fixture(send)
  await registry.dispatch(server,yes)
  await registry.dispatch(enable,yes)
  await expect(registry.dispatch(tools,async()=>{user.id='another';return true})).rejects.toThrow('changed')
  user.id='account'
  await expect(registry.dispatch(tools,async()=>{
    await expect(registry.dispatch(tools,yes)).rejects.toThrow('Finish')
    await registry.dispatch({type:'remove',id:'tasks'},yes)
    return true
  })).rejects.toThrow()
  expect(send).not.toHaveBeenCalled()
})

it('rejects malformed, oversized and unsupported replies without exposing upstream details',async()=>{
  for (const response of [
    new Response(server.token,{status:401}),
    new Response(server.token,{headers:{'Content-Type':'text/html'}}),
    Response.json({id:1,error:server.token,jsonrpc:'2.0'}),
    Response.json({id:999,result:hello,jsonrpc:'2.0'}),
    Response.json({id:1,result:{...hello,protocolVersion:'0'},jsonrpc:'2.0'}),
    Response.json({id:1,result:{...hello,extra:'x'.repeat(262145)},jsonrpc:'2.0'})
  ]) {
    await expect(runMcp(server,undefined,new AbortController().signal,()=>{},async()=>response)).rejects.toThrow(/^(MCP request failed with HTTP 401\. Check the endpoint and permissions\.|Could not complete the MCP request\. Verify the server and Streamable HTTP support\.)$/)
  }
})
