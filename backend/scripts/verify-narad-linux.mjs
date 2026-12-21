// Local Linux smoke test. Run inside an isolated test directory with the
// worker's two pinned npm packages installed. No E2B SDK or access key needed.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const path=process.argv[2] || fileURLToPath(new URL('../src/services/naradWorker.mjs',import.meta.url))
const child=spawn(process.execPath,[path],{
  stdio:['pipe','pipe','inherit'],timeout:55000,
  env:{PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR},
})
const exited=once(child,'exit')
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
async function drive(command){
  child.stdin.write(JSON.stringify({tab:0,...command})+'\n')
  return JSON.parse((await lines.next()).value)
}
try{
  assert.equal((await lines.next()).value,'ready')
  assert.equal((await drive({type:'open',url:'file:///etc/hosts'})).failed,true)
  const page=await drive({type:'open',url:'https://example.org/'})
  assert.equal(page.title,'Example Domain')
  assert.equal(page.url,'https://example.org/')
  assert.equal(Buffer.from(page.image,'base64').readUInt16BE(0),0xffd8)
  for(const type of ['view','reload','scroll']){
    const result=await drive({type,delta:340})
    assert.equal(result.title,page.title)
    assert.ok(result.image.length>1024)
  }
  assert.equal((await drive({type:'close'})).closed,true)
}finally{
  child.stdin.end()
  assert.equal((await exited)[0],0)
}
console.log('Local Chromium startup, protocol rejection, navigation, JPEG, reload, scroll and shutdown passed')
