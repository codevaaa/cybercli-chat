import { expect, it } from 'vitest'
import { destinations, parseSuggestion, askBrowser } from './browserGuide'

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
