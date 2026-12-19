import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { collect, combine } from './qa-manifest.mjs'

const version = '0.2.9'
const commit = 'a'.repeat(40)
const names = {
  windows: ['Codic Setup 0.2.9.exe'],
  linux: ['Codic-0.2.9.AppImage','codic-desktop_0.2.9_amd64.deb'],
  macos: ['x64','arm64'].flatMap(arch => ['dmg','zip'].map(ext => 'Codic-0.2.9-' + arch + '.' + ext)),
}
test('hashes seven unsigned QA payloads and rejects stale, incomplete, mixed and tampered metadata', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'codic-inventory-'))
  try {
    const parts = {}
    for (const [os, files] of Object.entries(names)) {
      const folder = path.join(directory,os)
      await mkdir(folder)
      await assert.rejects(collect(folder,os,version,commit), /Missing/)
      for (const filename of files) await writeFile(path.join(folder,filename), 'sample')
      parts[os] = await collect(folder,os,version,commit)
      await assert.rejects(collect(folder,os,'0.2.8',commit), /current version/)
    }
    const inventory = combine(parts,version,commit)
    assert.equal(inventory.signed,false)
    assert.equal(inventory.artifacts.length,7)
    for (const row of inventory.artifacts) {
      assert.equal(row.size,6)
      assert.equal(row.sha256,createHash('sha256').update('sample').digest('hex'))
      assert.equal(row.sha512,createHash('sha512').update('sample').digest('base64'))
    }
    assert.throws(()=>combine(parts, version, 'b'.repeat(40)), /identity/)
    assert.throws(()=>combine(parts, version, 'short'), /identity/)
    assert.throws(()=>combine({...parts, macos: null}, version, commit), /identity/)
    const row = parts.windows.artifacts[0]
    for (const property of [{arch:'arm64'}, {size:0}, {sha512:'invalid'}, {sha256:'invalid'}, {filename:'Codic-0.2.9-arm64.exe'}]) {
      assert.throws(()=>combine({...parts,windows:{...parts.windows,artifacts:[{...row,...property}]}},version,commit))
    }
    parts.windows.artifacts.push(row)
    assert.throws(()=>combine(parts,version,commit), /Duplicate/)
  } finally { await rm(directory,{recursive:true,force:true}) }
})
