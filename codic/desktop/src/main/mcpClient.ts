import type { McpTool } from '../shared/mcp'

const versions = ['2025-11-25','2025-06-18','2025-03-26']
const invalid = () => new Error('The MCP server returned an invalid or unsupported response.')
type Result = { tools?: McpTool[]; output?: string; failed?: boolean }
type Invocation = { name:string; arguments:Record<string,unknown> }

// Only accept the response to our outstanding request. A server cannot initiate
// client requests, invoke other tools, or cause its HTML to be rendered.
async function receive(response:Response, id:number) {
  const mime = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (!response.body || !['application/json','text/event-stream'].includes(mime ?? '')) {
    await response.body?.cancel()
    throw invalid()
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let pending = ''
  function parse(raw:string) {
    const data = JSON.parse(raw)
    if (data?.jsonrpc !== '2.0' || data.id !== id || data.method) return
    if (data.error || !data.result || typeof data.result !== 'object') throw invalid()
    return data.result
  }
  try {
    while (true) {
      const {value,done} = await reader.read()
      bytes += value?.length ?? 0
      if (bytes > 262144) throw invalid()
      pending += decoder.decode(value, {stream:!done})
      if (mime === 'text/event-stream') {
        const events = pending.split(/\r?\n\r?\n/)
        pending = events.pop()!
        for (const event of events) {
          const payload = event.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5).trimStart()).join('\n')
          if (payload) {
            const result = parse(payload)
            if (result) return result
          }
        }
      }
      if (done) {
        if (mime === 'application/json') {
          const result = parse(pending)
          if (result) return result
        }
        throw invalid()
      }
    }
  } finally { await reader.cancel().catch(()=>{}) }
}

// One approved operation per short-lived Streamable HTTP session.
export async function runMcp(server:{url:string;token:string}, call:Invocation|undefined, signal:AbortSignal, check:()=>void, send=fetch):Promise<Result> {
  const headers:Record<string,string> = { 'Content-Type':'application/json', Accept:'application/json, text/event-stream' }
  if (server.token) headers.Authorization = 'Bearer '+server.token
  const redact = (text:string) => server.token ? text.replaceAll(server.token,'[redacted]') : text
  let status = 0
  async function rpc(method:string, params:unknown, id?:number) {
    check()
    signal.throwIfAborted()
    const response = await send(server.url, {
      method:'POST', headers:{...headers}, redirect:'error', credentials:'omit', signal,
      body:JSON.stringify({jsonrpc:'2.0',method,params,id})
    })
    if (!response.ok) {
      status = response.status
      await response.body?.cancel()
      throw invalid()
    }
    if (!id) {
      await response.body?.cancel()
      if (response.status !== 202) throw invalid()
      return
    }
    const value = await receive(response,id)
    if (method === 'initialize') {
      const session = response.headers.get('MCP-Session-Id')
      if (session) {
        if (!/^[\x21-\x7e]{1,512}$/.test(session)) throw invalid()
        headers['MCP-Session-Id'] = session
      }
    }
    return value
  }
  try {
    const hello = await rpc('initialize',{protocolVersion:versions[0], capabilities:{},clientInfo:{name:'Codic',version:'1.0.0'}},1)
    if (!versions.includes(hello.protocolVersion) || !hello.capabilities?.tools) throw invalid()
    headers['MCP-Protocol-Version'] = hello.protocolVersion
    await rpc('notifications/initialized',{})
    if (!call) {
      const tools:McpTool[] = []
      let cursor:string | undefined
      for (let id=2;id<=5;id++) {
        const list = await rpc('tools/list',{cursor},id)
        if (!Array.isArray(list.tools)) throw invalid()
        for (const tool of list.tools) {
          if (typeof tool?.name !== 'string' || !/^[\w.-]{1,128}$/.test(tool.name) || redact(tool.name)!==tool.name ||
              tools.some(t=>t.name===tool.name) || tool.inputSchema?.type!=='object') continue
          tools.push({name:tool.name,description:redact(String(tool.description ?? '')).slice(0,800),
            schema:redact(JSON.stringify(tool.inputSchema,null,2)).slice(0,6000)})
          if (tools.length === 64) break
        }
        if (!list.nextCursor || tools.length === 64) break
        if (typeof list.nextCursor !== 'string' || list.nextCursor.length>2048) throw invalid()
        cursor = list.nextCursor
      }
      return { tools }
    }
    const value = await rpc('tools/call',call,2)
    if (!Array.isArray(value.content)) throw invalid()
    const text = value.content.map((v:Record<string,unknown>)=>v?.type==='text' && typeof v.text==='string' ? v.text : '[Non-text result omitted]').join('\n')
    const output = text || JSON.stringify(value.structuredContent ?? null,null,2)
    return { output:redact(output).slice(0,24000), failed:value.isError===true }
  } catch {
    if (signal.aborted) throw new Error('Request interrupted. Check the server before retrying an action.')
    if (status) throw new Error('MCP request failed with HTTP '+status+'. Check the endpoint and permissions.')
    throw new Error('Could not complete the MCP request. Verify the server and Streamable HTTP support.')
  } finally {
    if (headers['MCP-Session-Id'] && !signal.aborted) {
      try {
        check()
        const closed = await send(server.url,{method:'DELETE',headers,credentials:'omit',redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(1500)])})
        await closed.body?.cancel()
      } catch { /* Session termination is optional. */ }
    }
  }
}
