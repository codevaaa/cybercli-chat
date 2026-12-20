import assert from 'node:assert/strict'
import { test } from 'node:test'
import path from 'node:path'
import { createRequire } from 'node:module'
import { verifyDmg } from './verify-macos-dmg.mjs'

const require = createRequire(import.meta.url)
test('the isolated candidate config requires a team and keeps QA unsigned',async()=>{
  const previous = process.env.CODIC_MAC_TEAM_ID
  try {
    delete process.env.CODIC_MAC_TEAM_ID
    assert.throws(()=>require('./macos-signed.cjs'),/team ID/)
    process.env.CODIC_MAC_TEAM_ID = 'TEAM123456'
    const config = require('./macos-signed.cjs')
    const { validateConfiguration } = require('app-builder-lib/out/util/config/config')
    await validateConfiguration(config,{isEnabled:false})
    assert.equal(config.forceCodeSigning,true)
    assert.equal(config.mac.identity,'(TEAM123456)')
    assert.equal(config.mac.notarize,true)
    assert.equal(config.mac.hardenedRuntime,true)
    assert.equal(config.dmg.sign,true)
    assert.equal(require('../package.json').build.mac.identity,null)
  } finally {
    if (previous === undefined) delete process.env.CODIC_MAC_TEAM_ID
    else process.env.CODIC_MAC_TEAM_ID = previous
  }
})

const input = {image:path.resolve('Codic-1.0.0-arm64.dmg'), arch:'arm64', mode:'signed', team:'TEAM123456'}
test('signatures, tickets and Gatekeeper checks precede native launch',async()=>{
  const calls = []
  await verifyDmg(input,(cmd,args)=>{
    calls.push([cmd,...args])
    if (cmd === 'plutil') return require('../package.json').version
  })
  assert.deepEqual(calls.map(c=>c[0]),['codesign','xcrun','spctl','hdiutil','ditto','hdiutil','codesign','xcrun','spctl','plutil',process.execPath])
  assert.ok(calls[0].some(arg=>arg.includes(input.team)))
  assert.ok(calls[3].includes('-readonly'))
  assert.equal(calls[3].at(-2),calls[5].at(-1))
  assert.ok(calls[6].some(arg=>arg.includes('com.codeva.codic')))
  assert.equal(calls[6].at(-1),calls[4].at(-1))
  assert.equal(calls[10].at(-2),path.join(calls[4].at(-1),'Contents/MacOS/Codic'))
})
test('reject an invalid team, architecture, untrusted ticket or missing mode before launch',async()=>{
  for (const override of [{team:''},{team:'" OR '},{arch:'x64'},{mode:undefined}]) {
    await assert.rejects(verifyDmg({...input,...override},()=>{throw Error('unexpected command')}),assert.AssertionError)
  }
  for(const stop of ['codesign','xcrun','spctl']){
    const calls=[]
    await assert.rejects(verifyDmg(input,cmd=>{calls.push(cmd);if(cmd===stop) throw Error('rejected')}),/rejected/)
    assert.ok(!calls.includes('hdiutil'))
  }
})
test('QA mounts read only and detaches on a failed copy without launching',async()=>{
  const calls=[]
  await assert.rejects(verifyDmg({...input,mode:'qa'},(cmd,args)=>{
    calls.push([cmd,args[0]])
    if(cmd==='ditto') throw Error('copy failed')
  }),/copy failed/)
  assert.equal(calls.length,3)
  assert.deepEqual(calls.at(-1),['hdiutil','detach'])
})
