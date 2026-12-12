import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

// Also consumed by scripts/import-skills.mjs using Node 24's native type stripping.
export const skillLimit = 64 * 1024
const marker = '.codic-import.json'
const textFile = /\.(md|txt|json|mjs|js|ts|css|py|html|svg|ya?ml)$/i
const resource = /\.(png|jpe?g|webp|mp3|wav|woff2?)$/i
const license = /^(?:licen[sc]e|notice|copyright)(?:\..+)?$/i
const secretFile = /(?:^\.|^id_(?:rsa|ed25519)|credentials?|secrets?|private[-_]?key|\.pem$|\.key$|^auth\.json$)/i
const sensitive = /-----BEGIN (?:\w+ )?PRIVATE KEY-----|(?:mongodb(?:\+srv)?|https?):\/\/[^/\s:@]+:[^/\s@]+@|(?:sk-(?:proj-)?|AIza|gh[pousr]_)[A-Za-z0-9_-]{24,}|eyJ[A-Za-z0-9_-]{14,}\.[A-Za-z0-9_-]{16,}\.|(?:api[_-]?key|password|secret|access[_-]?token)['"]?\s*[:=]\s*["']?[A-Za-z0-9+_./-]{16,}/i

export function safeSkillText(data:Buffer) {
  const text = data.toString('utf8')
  return data.includes(0) || sensitive.test(text) ? '' : text
}

function problem(message:string):never { throw new Error('Skills · '+message) }
function digest(data:Buffer) { return createHash('sha256').update(data).digest('hex') }
type ImportReport = { added:number; updated:number; unchanged:number; excluded:number; skipped:string[] }
type Tree = Map<string,Buffer>

// Only ordinary files. Links, hard links and hidden data never enter a skill.
// Existing destination trees are compared strictly, including extra files.
async function snapshot(root:string, source:boolean, report:ImportReport):Promise<Tree> {
  const files:Tree = new Map()
  let entries=0, bytes=0
  const visit = async (dir:string, depth:number):Promise<void>=>{
    if(depth>12) problem('folder nesting exceeds the limit')
    for(const name of (await readdir(dir)).sort()){
      if(++entries>1600) problem('too many files')
      const file=path.join(dir,name)
      const rel=path.relative(root,file).split(path.sep).join('/')
      const info=await lstat(file)
      const hidden=secretFile.test(name) && name!=='.gitignore'
      if (!source && rel===marker && info.isFile() && info.nlink===1) continue
      if (hidden || info.isSymbolicLink() || /^node_modules$|\.backup$/i.test(name)) {
        if (!source) problem('local changes detected')
        report.excluded++
        continue
      }
      if(info.isDirectory()) { await visit(file,depth+1); continue }
      const text=textFile.test(name) || license.test(name) || name==='.gitignore'
      if(!info.isFile() || info.nlink!==1 || (!text && !resource.test(name)) || info.size>4*1024*1024){
        if(!source) problem('local changes detected')
        report.excluded++
        continue
      }
      if((bytes+=info.size)>32*1024*1024) problem('more than 32 MB')
      const data=await readFile(file)
      if(text && data.length && !safeSkillText(data)){
        if(!source) problem('local changes detected')
        report.excluded++
        continue
      }
      files.set(rel,data)
    }
  }
  await visit(root,0)
  return files
}

function checksum(tree:Tree) {
  const hash=createHash('sha256')
  for(const [name,file] of tree) hash.update(JSON.stringify([name,digest(file)]))
  return hash.digest('hex')
}

async function validDirectory(folder:string) {
  const stat=await lstat(folder)
  if(!stat.isDirectory() || stat.isSymbolicLink() || path.relative(folder,await realpath(folder))) problem('choose a local folder without links')
}

async function install(destination:string,sourceName:string,files:Tree) {
  const name='codic-'+sourceName.toLowerCase()
  const target=path.join(destination,name)
  const skill=files.get('SKILL.md')
  if(!skill || !skill.length || skill.length>skillLimit) problem('missing, private or oversized SKILL.md')
  const original=digest(skill)
  const body=skill.toString('utf8')
  // Keep attribution, licensing and relative links unchanged.
  const front=/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(body)
  if(front) files.set('SKILL.md',Buffer.from(front[0].replace(/^name:[^\r\n]*/m,'name: '+name)+body.slice(front[0].length)))
  const hash=checksum(files)
  const exists=await lstat(target).then(()=>true,(e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return false;throw e})
  if(exists) {
    await validDirectory(target)
    const meta=path.join(target,marker)
    const info=await lstat(meta).catch(()=>undefined)
    if(!info?.isFile() || info.nlink!==1 || info.size>4096) problem('existing folder preserved')
    const previous=JSON.parse(await readFile(meta,'utf8'))
    if(previous.format!==1 || previous.source!==sourceName) problem('existing folder preserved')
    const old=await snapshot(target,false,{added:0,updated:0,unchanged:0,excluded:0,skipped:[]})
    if(previous.hash!==checksum(old)) problem('local changes preserved')
    if(previous.hash===hash && previous.original===original) return 'unchanged'
  }

  // Stage each skill as a unit. A failed swap restores the previous version.
  const temp=await mkdtemp(path.join(destination,'.codic-stage-'))
  const staged=path.join(temp,'new')
  const old=path.join(temp,'old')
  let restoring=false
  try {
    for(const [rel,content] of files){
      const file=path.join(staged,rel)
      await mkdir(path.dirname(file),{recursive:true})
      await writeFile(file,content,{flag:'wx',mode:0o600})
    }
    await writeFile(path.join(staged,marker),JSON.stringify({format:1,source:sourceName,original,hash,files:files.size}),{flag:'wx'})
    if(exists) { await rename(target,old); restoring=true }
    try { await rename(staged,target) }
    catch(e) { if(restoring) await rename(old,target); restoring=false; throw e }
    restoring=false
    return exists?'updated':'added'
  } finally {
    if(!restoring && path.dirname(temp)===destination && path.basename(temp).startsWith('.codic-stage-')) {
      await rm(temp,{recursive:true,force:true})
    }
  }
}

let importing=false
export async function importSkills(destination:string, source=path.join(homedir(),'.agents','skills')):Promise<ImportReport>{
  if(importing) problem('another import is running')
  importing=true
  try {
    const report:ImportReport={added:0,updated:0,unchanged:0,excluded:0,skipped:[]}
    source=path.resolve(source)
    destination=path.resolve(destination)
    if([path.relative(source,destination),path.relative(destination,source)].some(rel=>rel==='' || (!path.isAbsolute(rel) && !rel.startsWith('..'+path.sep)))) problem('source and destination overlap')
    await validDirectory(source).catch(()=>problem('no local .agents/skills directory was found'))
    await mkdir(destination,{recursive:true})
    await validDirectory(destination)
    const entries=await readdir(source,{withFileTypes:true})
    if(entries.length>250) problem('the source has more than 250 entries')
    for(const entry of entries) {
      if(!entry.isDirectory() || entry.isSymbolicLink() || !/^[a-z0-9][a-z0-9_.-]{0,92}$/i.test(entry.name)) { report.excluded++; continue }
      try {
        const folder=path.join(source,entry.name)
        await validDirectory(folder)
        const result=await install(destination,entry.name,await snapshot(folder,true,report))
        report[result]++
      } catch(e) {
        const message=e instanceof Error && e.message.startsWith('Skills · ') ? e.message.slice(9) : 'could not import safely'
        report.skipped.push(entry.name+' — '+message)
      }
    }
    return report
  } finally { importing=false }
}
