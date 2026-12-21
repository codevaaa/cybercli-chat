// Run after publication, from the repo root. The preview stays independent
// of the signed update channels and can be rolled back by reverting its JSON.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { combine } from '../codic/desktop/scripts/qa-manifest.mjs'

const repository = 'codevaaa/cybercli-chat'
export function previewCatalog(manifest, release, tagRef) {
  const { version, commit, artifacts } = manifest
  const parts = {}
  for (const platform of ['windows','macos','linux']) {
    parts[platform] = { ...manifest, artifacts:artifacts.filter(row => row.platform === platform) }
  }
  assert.deepEqual(combine(parts,version,commit),manifest)
  assert.equal(release.tag_name,'codic-preview-'+version)
  // For releases attached to an existing tag, GitHub may report the default
  // branch as target_commitish. Verify the actual lightweight tag against CI.
  if(tagRef){
    assert.equal(tagRef.ref,'refs/tags/'+release.tag_name)
    assert.equal(tagRef.object?.type,'commit')
    assert.equal(tagRef.object.sha,commit)
  }
  if(!tagRef || release.target_commitish!=='main')assert.equal(release.target_commitish,commit)
  assert.equal(release.draft,false)
  assert.equal(release.prerelease,true)
  assert.equal(release.assets.length,6)
  const files = {}
  const uploaded = name => {
    const asset=release.assets.find(row=>row.name===name)
    assert.equal(asset?.state,'uploaded','Missing upload '+name)
    assert.equal(asset.browser_download_url,'https://github.com/'+repository+'/releases/download/'+release.tag_name+'/'+name)
    return asset
  }
  uploaded('SHA256SUMS.txt')
  for(const row of artifacts) {
    if(row.format==='zip') continue
    const {platform,arch,format,size,sha256} = row
    const name = row.filename.replaceAll(' ','-')
    const asset=uploaded(name)
    assert.equal(asset.size,size)
    assert.equal(asset.digest,'sha256:'+sha256)
    files[[platform,arch,format].join('-')]={name,size,sha256}
  }
  assert.equal(Object.keys(files).length,5)
  return {version,commit,files}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const manifest=JSON.parse(await readFile(process.argv[2],'utf8'))
  const {version}=JSON.parse(await readFile('codic/desktop/package.json','utf8'))
  assert.equal(manifest.version,version)
  const response=await fetch('https://api.github.com/repos/'+repository+'/releases/tags/codic-preview-'+version,{
    redirect:'error',signal:AbortSignal.timeout(20000)
  })
  assert.ok(response.ok,'Public release lookup failed, status '+response.status)
  const ref=await fetch('https://api.github.com/repos/'+repository+'/git/ref/tags/codic-preview-'+version,{
    redirect:'error',signal:AbortSignal.timeout(20000)
  })
  assert.ok(ref.ok,'Preview tag lookup failed, status '+ref.status)
  const tagRef=await ref.json()
  assert.ok(tagRef?.object)
  const catalog=previewCatalog(manifest,await response.json(),tagRef)
  await writeFile('frontend/src/pages/public/codic/preview.json',JSON.stringify({version:catalog.version,files:catalog.files},null,2)+'\n')
  console.log('Verified five public installers for Codic '+catalog.version)
}
