// @vitest-environment jsdom
import {act} from 'react'
import {createRoot} from 'react-dom/client'
import {it, expect, vi} from 'vitest'
import {UsagePage} from './SpecialPages'

it('shows individual token deductions without waiting for the next credit, and stops refreshing on exit',async()=>{
  vi.useFakeTimers()
  const host=document.createElement('div')
  const root=createRoot(host)
  let used=1
  const getSummary=vi.fn(async()=>({user:{plan:'free'},limits:{
    monthlyTokens:{limit:100,used,remaining:100-used,resetsAt:null},
    credits:{label:'Credits',used:1,total:1,remaining:0},
  }}))
  const getUsage=vi.fn(async()=>({byModel:[],daily:[],totals:{requests:1,inputTokens:used,outputTokens:0}}))
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  vi.stubGlobal('codic',{account:{getSummary,getUsage}})
  try {
    await act(async()=>root.render(<UsagePage/>))
    expect(host.textContent).toContain('99 tokens left')
    used=3
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000)})
    expect(host.textContent).toContain('97 tokens left')
    used=100
    await act(async()=>{window.dispatchEvent(new Event('focus'))})
    expect(host.textContent).toContain('0 tokens left')
  } finally {
    await act(async()=>root.unmount())
    await vi.advanceTimersByTimeAsync(30000)
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
  expect(getSummary).toHaveBeenCalledTimes(3)
})
