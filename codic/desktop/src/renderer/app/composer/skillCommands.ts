export type SkillOption = {name:string; path:string; enabled:boolean; description?:string; scope?:string}

export function matchSkills(text:string, skills:SkillOption[]) {
  const match=/^\/skill:([\w.-]*)$/i.exec(text.trimStart())
  if (!match) return []
  const term=match[1].toLowerCase()
  const rank=(s:SkillOption)=>s.name.toLowerCase()===term ? 0 : s.name.toLowerCase().startsWith(term) ? 1 : 2
  return skills.filter(s=>s.enabled && s.path && s.name && s.name.toLowerCase().includes(term)).sort((a,b)=>rank(a)-rank(b))
}

export function parseSkill(text:string, skills:SkillOption[]) {
  const match=/^\/skill:([^\s]*)(?:\s+([\s\S]*))?$/i.exec(text.trim())
  if(!match) return null
  const choices=skills.filter(s=>s.enabled && s.path && s.name?.toLowerCase()===match[1].toLowerCase())
  if(choices.length!==1) throw new Error(choices.length ? 'Several skills share this name. Choose one from +.' : 'Choose an enabled skill from + or type /skill: to see available skills.')
  const {name,path}=choices[0]
  return {text:match[2]?.trim()??'',skill:{type:'skill' as const,name,path}}
}
