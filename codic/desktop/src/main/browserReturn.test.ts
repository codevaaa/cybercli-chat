import { it, expect, vi } from 'vitest'
import { listenForBrowser } from './browserReturn'
import { website } from './signIn'

const challenge = 'a'.repeat(43)
const ticket = 'b'.repeat(43)
const headers = { origin: website, 'content-type': 'application/json' }
const message = { method: 'POST', headers, body: JSON.stringify({ticket}) }

it('accepts one ticket for the correct browser attempt and waits for the session save', async () => {
  const receive = vi.fn()
  const bridge = await listenForBrowser(challenge, receive)
  const url = 'http://127.0.0.1:' + bridge.port + '/codic/auth/' + challenge
  try {
    expect((await fetch(url, {...message, headers:{...headers, origin:website+'.invalid'}})).status).toBe(403)
    expect((await fetch(url+'x', message)).status).toBe(403)
    expect((await fetch(url, {...message, body:'not json'})).status).toBe(400)
    expect((await fetch(url, {...message, body:'x'.repeat(129)})).status).toBe(400)
    expect((await fetch(url, {...message, headers:{...headers, 'content-type':'text/plain'}})).status).toBe(400)
    expect((await fetch(url, {...message, body:'{}'})).status).toBe(400)
    const preflight = await fetch(url, {method:'OPTIONS',headers})
    expect(preflight.headers.get('access-control-allow-origin')).toBe(website)
    expect(receive).not.toHaveBeenCalled()
    const result = fetch(url, message)
    await vi.waitFor(()=>expect(receive).toHaveBeenCalledWith(ticket))
    expect((await fetch(url, message)).status).toBe(410)
    bridge.saved()
    expect((await result).status).toBe(204)
    expect(receive).toHaveBeenCalledTimes(1)
  } finally { bridge.close() }
})

it('never acknowledges a failed delivery as signed in', async () => {
  const bridge = await listenForBrowser(challenge, () => {throw Error('cancelled')})
  try {
    const res = await fetch('http://127.0.0.1:'+bridge.port+'/codic/auth/'+challenge,message)
    expect(res.status).toBe(409)
  } finally { bridge.close() }
})
