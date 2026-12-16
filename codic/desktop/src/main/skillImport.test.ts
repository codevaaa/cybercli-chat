import { realpathSync } from 'node:fs'
import {expect,it} from 'vitest'
import {mkdir,mkdtemp,writeFile,rm,readFile} from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {importSkills} from './skillImport.js'
import {listSkills,contextForTask,withSkillScope} from './taskContext.js'

it('copies a guide, attaches references on request, refreshes safely and keeps local edits',async()=>{
  const root=await mkdtemp(path.join(realpathSync.native(os.tmpdir()),'codic-skill-'))
  try{
    const source=path.join(root,'source'),dest=path.join(root,'dest')
    const guide=path.join(source,'design')
    await mkdir(guide,{recursive:true})
    const body='---\nname: design\ndescription: Check colors\n---\nRead [notes](colors.md)'
    await writeFile(path.join(guide,'SKILL.md'),body)
    await writeFile(path.join(guide,'colors.md'),'Use sufficient contrast')
    await writeFile(path.join(guide,'.env'),'test data')
    await writeFile(path.join(guide,'unsupported.xyz'),'skip')
    await writeFile(path.join(guide,'binary.md'),Buffer.from([0,1]))
    await expect(importSkills(dest,source)).resolves.toMatchObject({added:1,excluded:3})
    await expect(importSkills(dest,source)).resolves.toMatchObject({unchanged:1})
    const skills=listSkills(dest,[])
    const skill=skills.find(s=>s.name==='codic-design')!
    expect(skill.scope).toBe('imported')
    const input=[{type:'skill',path:skill.path}]
    expect(contextForTask(root,[],skills)).toBe('')
    expect(contextForTask(root,input,skills)).toContain('Use sufficient contrast')
    expect(withSkillScope('Review',input,skills)).toContain('Check colors')
    expect(()=>contextForTask(root,input,listSkills(dest,[skill.path]))).toThrow('disabled')
    await writeFile(path.join(guide,'colors.md'),'Changed')
    await expect(importSkills(dest,source)).resolves.toMatchObject({updated:1})
    await writeFile(skill.path,'Local edits')
    const report=await importSkills(dest,source)
    expect(report.skipped[0]).toContain('local changes')
    expect(await readFile(skill.path,'utf8')).toBe('Local edits')
    expect(await readFile(path.join(guide,'SKILL.md'),'utf8')).toBe(body)
    await expect(importSkills(source,source)).rejects.toThrow('overlap')
  }finally{ await rm(root,{recursive:true,force:true}) }
})
