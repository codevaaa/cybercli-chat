import {it,expect} from 'vitest'
import {naradMicRequest,naradUrl} from './narad'

it('only asks for microphone permission for the exact top-level Narad page',()=>{
  const input={requestingUrl:naradUrl,isMainFrame:true,mediaTypes:['audio']}
  expect(naradMicRequest(naradUrl,input)).toBe(true)
  for(const change of [{mediaTypes:['video']},{mediaTypes:['audio','video']},{mediaTypes:[]},
    {isMainFrame:false},{requestingUrl:naradUrl+'?x'}]){
    expect(naradMicRequest(naradUrl,{...input,...change})).toBe(false)
  }
  expect(naradMicRequest('https://example.org',input)).toBe(false)
})
