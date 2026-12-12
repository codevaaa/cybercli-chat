import { homedir } from 'node:os'
import path from 'node:path'
import { importSkills } from '../src/main/skillImport.ts'

const root=process.env.CYBERCODER_HOME || path.join(homedir(),'.cybercoder')
const result=await importSkills(path.join(root,'skills'))
console.log(JSON.stringify(result,null,2))
if(result.skipped.length) process.exitCode=1
