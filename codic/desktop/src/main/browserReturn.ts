import { createServer, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { website } from './signIn.js'

// The browser can deliver only a single opaque ticket. Tokens and the verifier
// never cross this socket. Keep the protocol handler for restarts and browsers
// that block loopback access.
export async function listenForBrowser(challenge: string, receive: (ticket: string) => void) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new Error('Invalid challenge')
  let active = true
  let pending: ServerResponse | undefined
  let timer: NodeJS.Timeout
  let port: number
  const close = (status = 410) => {
    if (!active) return
    active = false
    clearTimeout(timer)
    if (pending) pending.writeHead(status).end()
    server.close()
  }
  const server = createServer({ maxHeaderSize: 4096, requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    res.setHeader('Connection', 'close')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== '127.0.0.1:' + port || req.headers.origin !== website ||
        req.url !== '/codic/auth/' + challenge) {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Access-Control-Allow-Origin', website)
    if (!active || pending) { res.writeHead(410).end(); return }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Allow-Private-Network', 'true')
      res.writeHead(204).end()
      return
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' ||
        !(Number(req.headers['content-length']) <= 128)) { res.writeHead(400).end(); return }
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      let ticket
      try { ticket = JSON.parse(body)?.ticket } catch { /* reject below */ }
      if (typeof ticket !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) { res.writeHead(400).end(); return }
      if (!active || pending) { res.writeHead(410).end(); return }
      pending = res
      clearTimeout(timer)
      // Accepted but unconfirmed. Don't replay a potentially spent ticket.
      timer = setTimeout(() => close(202), 12_000)
      try { receive(ticket) } catch { close(409) }
    })
  })
  server.maxConnections = 8
  server.setTimeout(16000)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') { server.close(); throw new Error('No browser return address') }
  port = address.port
  timer = setTimeout(() => close(), 15 * 60_000)
  server.unref()
  server.on('error', () => close())
  return { port, close, saved: () => close(204) }
}
