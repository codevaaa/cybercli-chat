export const MODELS = [
  { id: 'codeva/abhimanyu',                    name: 'Abhimanyu (Default)',  tag: 'Abhimanyu', color: '#EC4899', desc: 'General chat and writing', kali: false, caps: ['code', 'vision'] },
  { id: 'codeva/ravan',                     name: 'Ravan',                tag: 'Ravan',     color: '#EF4444', desc: 'Code and debugging', kali: false, caps: ['code'] },
  { id: 'codeva/madhav',            name: 'Madhav',               tag: 'Madhav',    color: '#F59E0B', desc: 'Analysis and research', kali: false, caps: ['research', 'code'] },
  { id: 'codeva/arjun',                   name: 'Arjun',                tag: 'Arjun',     color: '#10B981', desc: 'Quick questions', kali: false, caps: ['speed'] },
]

export function workspaceModel(value) {
  return MODELS.find(item=>item.id===value || item.tag.toLowerCase()===value?.toLowerCase()) || MODELS[0]
}
