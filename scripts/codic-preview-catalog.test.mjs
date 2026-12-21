import { test } from 'node:test'
import assert from 'node:assert/strict'
import {previewCatalog} from './codic-preview-catalog.mjs'

const version='1.2.3'
const commit='a'.repeat(40)
const manifest={product:'Codic',channel:'codic-qa',signed:false,version,commit,artifacts:[
  ['windows','x64','exe','Codic Setup 1.2.3.exe'],
  ['linux','x64','deb','codic-desktop_1.2.3_amd64.deb'],
  ['linux','x64','AppImage','Codic-1.2.3.AppImage'],
  ...['x64','arm64'].flatMap(a=>['dmg','zip'].map(f=>['macos',a,f,'Codic-1.2.3-'+a+'.'+f]))
].map(([platform,arch,format,filename])=>({platform,arch,format,filename,size:42,sha256:'a'.repeat(64),sha512:'a'.repeat(86)+'=='}))
.sort((a,b)=>a.filename.localeCompare(b.filename,'en'))}
const tag_name='codic-preview-'+version
const release={tag_name,target_commitish:commit,prerelease:true,draft:false,assets:[
  'SHA256SUMS.txt', ...manifest.artifacts.filter(a=>a.format!=='zip').map(a=>a.filename.replaceAll(' ','-'))
].map(name=>({name,state:'uploaded',size:42,digest:'sha256:'+'a'.repeat(64),
  browser_download_url:'https://github.com/codevaaa/cybercli-chat/releases/download/'+tag_name+'/'+name}))}
test('matches public assets to a complete inventory, excluding zip packages',()=>{
  const {files}=previewCatalog(manifest,release)
  assert.equal(Object.keys(files).length,5)
  assert.equal(files['windows-x64-exe'].name,'Codic-Setup-1.2.3.exe')
  assert.equal(files['macos-arm64-dmg'].size,42)
  assert.equal(files['linux-x64-AppImage'].sha256,'a'.repeat(64))
})
test('rejects draft, stale, missing, misdirected and corrupted uploads',()=>{
  for (const change of [{draft:true},{prerelease:false},{target_commitish:'b'.repeat(40)},{tag_name:'wrong'},{assets:[]}])
    assert.throws(()=>previewCatalog(manifest,{...release,...change}))
  for(const change of [{size:43},{digest:'bad'},{state:'failed'},{browser_download_url:'https://example.test/'}]){
    const out=structuredClone(release)
    Object.assign(out.assets[1],change)
    assert.throws(()=>previewCatalog(manifest,out))
  }
  assert.throws(()=>previewCatalog({...manifest,signed:true},release))
})

test('a release targeting main requires a verified tag pointing to the tested commit',()=>{
  const existing={...release,target_commitish:'main'}
  const tag={ref:'refs/tags/'+tag_name,object:{type:'commit',sha:commit}}
  assert.equal(previewCatalog(manifest,existing,tag).commit,commit)
  assert.throws(()=>previewCatalog(manifest,existing))
  assert.throws(()=>previewCatalog(manifest,existing,{...tag,ref:'refs/tags/other'}))
  assert.throws(()=>previewCatalog(manifest,existing,{...tag,object:{type:'commit',sha:'b'.repeat(40)}}))
  assert.throws(()=>previewCatalog(manifest,existing,{...tag,object:{type:'tree',sha:commit}}))
})
