import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import {afterEach,expect,it,vi} from 'vitest'
import CookieConsent from './CookieConsent'

afterEach(()=>{
  localStorage.removeItem('cookie-consent')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('saves only selected optional preferences and respects them after remount', async()=>{
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)
  const host=document.createElement('div')
  const root=createRoot(host)
  async function render(){
    await act(async()=>root.render(<MemoryRouter><CookieConsent/></MemoryRouter>))
    await act(async()=>{vi.advanceTimersByTime(1100)})
  }
  await render()
  await act(async()=>host.querySelector<HTMLButtonElement>('[aria-expanded]')!.click())
  await act(async()=>host.querySelector<HTMLInputElement>('input')!.click())
  await act(async()=>host.querySelector<HTMLButtonElement>('#cv-consent-options button')!.click())
  expect(JSON.parse(localStorage.getItem('cookie-consent')!)).toMatchObject({essential:true,analytics:true,marketing:false})
  await act(async()=>root.render(null))
  await render()
  expect(host.querySelector('aside')).toBeNull()
  await act(async()=>root.unmount())
})
