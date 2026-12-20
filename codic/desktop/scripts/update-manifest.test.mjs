import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyUpdateManifest } from './update-manifest.mjs'

test('bind the installed update channel and signer to the exact candidate', () => {
  const input = { version:'1.0.0', filename:'Codic Setup 1.0.0.exe', size:128, sha512:'expected', publisher:'Trusted' }
  const file = { url:input.filename, size:128, sha512:'expected' }
  const info = { version:input.version, files:[file], path:file.url, sha512:file.sha512 }
  const config = { provider:'generic', url:'https://cybercli-api.onrender.com/api/v1/downloads/codic/updates', publisherName:['Trusted'] }
  const check = (manifest={}, settings={}) => verifyUpdateManifest(JSON.stringify({...info,...manifest}),JSON.stringify({...config,...settings}),input)
  check()
  check({}, {publisherName:input.publisher})
  for (const change of [{version:'0.9.0'},{path:'old.exe'},{sha512:'other'},{files:[file,file]},{files:[{...file,url:'other.exe'}]},{files:[{...file,size:0}]},{files:[{...file,sha512:'wrong'}]}]) {
    assert.throws(() => check(change))
  }
  for (const change of [{url:'https://example.com'},{provider:'github'},{publisherName:null},{publisherName:['Trusted','Extra']}]) {
    assert.throws(() => check({},change))
  }
})
