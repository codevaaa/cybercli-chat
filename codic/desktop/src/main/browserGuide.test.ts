import { expect, it } from 'vitest'
import { destinations, parseSuggestion, askBrowser } from './browserGuide'

it('keeps only exact quotes from the claimed tab and never uses model-supplied URLs',()=>{
  const reading={text:'Purple flowers outside.',links:[],sources:[{id:'second',title:'Indoor plants',url:'https://example.org/private',text:'Ferns need indirect light.'}]}
  const verified={source:2,quote:'indirect light'}
  const reply={answer:'Keep these in shade.',citations:[
    {...verified,url:'https://other.example.org/'},verified,{source:1,quote:'indirect light'},{source:2,quote:'fake quote'},
    {source:4,quote:'outside'},{source:'1',quote:'outside'},null
  ]}
  expect(parseSuggestion(JSON.stringify(reply),[],reading)).toEqual({answer:reply.answer,citations:[verified]})
})

it('only offers distinct links from the same origin',()=>{
  const links = ['https://example.org/start','https://example.org/end','http://example.org/end','https://example.org:8000/','https://me@example.org/','data:,test','invalid','https://other.example.org/a']
  expect(destinations(links[0],links.map(x=>[x,'label']))).toEqual([[links[1],'label']])
})
it('uses a local index as the only possible destination',()=>{
  const url = 'https://example.org/guide'
  expect(parseSuggestion(JSON.stringify({answer:'Read',link:1,destination:'file:///a'}),[url])).toEqual({answer:'Read',link:1,destination:url})
  for(const link of [0,-1,2,0.5,'1',false]) expect(parseSuggestion(JSON.stringify({answer:'Read',link}),[url])).toEqual({answer:'Read'})
  expect(parseSuggestion('Some text',[])).toEqual({answer:'Some text'})
  for(const s of ['','{}','null']) expect(()=>parseSuggestion(s,[])).toThrow()
})
it('limits questions and requests no tools or destination URLs from the model',async()=>{
  const ask = (question:string)=>askBrowser({
    apiBaseUrl:'https://example.org',getAccessToken:async()=>'test',
    fetchImpl:async(_url,opts)=>{
      const body=JSON.parse(String(opts?.body))
      expect(body.tools).toBeUndefined()
      expect(JSON.stringify(body.messages)).not.toContain('private-path')
      return new Response('data: {"type":"text","text":"A guide"}\n\ndata: {"type":"done"}\n\n')
    }
  },question,{text:'Visit the guide',links:['Open']},['https://example.org/private-path'],new AbortController().signal)
  await expect(ask('')).rejects.toThrow()
  await expect(ask('a'.repeat(1201))).rejects.toThrow()
  await expect(ask('Help')).resolves.toEqual({answer:'A guide'})
})

it('asks the selected custom model without requesting a hosted token or tools',async()=>{
  const opts = {apiBaseUrl:'https://example.org',getAccessToken:async():Promise<string>=>{throw Error('no hosted token')}}
  const input = {text:'Local excerpt',links:[],sources:[{id:'second',title:'Private title',url:'https://example.org/private-path',text:'Secondary excerpt'}]}
  const signal = new AbortController().signal
  const slug = 'endpoint:demo:fixture'
  await expect(askBrowser(opts,'Read',input,[],signal,slug)).rejects.toThrow('Reconnect')
  const providers={resolve(id:string){
    expect(id).toBe(slug)
    return {model:'fixture',provider:{async *chat(req:{model:string;tools?:unknown;messages:unknown}){
      expect(req.model).toBe('fixture')
      expect(req.tools).toBeUndefined()
      expect(JSON.stringify(req.messages)).toContain('Local excerpt')
      expect(JSON.stringify(req.messages)).toContain('Secondary excerpt')
      expect(JSON.stringify(req.messages)).not.toMatch(/Private title|private-path/)
      yield {type:'text',text:'Read the excerpt'}
      yield {type:'done',reason:'stop'}
    }}}
  }} as unknown as NonNullable<Parameters<typeof askBrowser>[6]>
  await expect(askBrowser(opts,'Read',input,[],signal,slug,providers)).resolves.toEqual({answer:'Read the excerpt'})
})
