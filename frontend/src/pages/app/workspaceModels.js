export const MODELS = [
  { id: 'codeva/abhimanyu',                    name: 'Abhimanyu (Default)',  tag: 'Abhimanyu', color: '#EC4899', desc: 'The All-Rounder Prodigy (Cloudflare 70B + FLUX)', kali: false, caps: ['code', 'vision'] },
  { id: 'codeva-ravan-v1',                     name: 'Ravan',                tag: 'Ravan',     color: '#EF4444', desc: 'God-Tier brute force coder. Unimaginable coding power and elite intelligence.', kali: false, caps: ['code'] },
  { id: 'opencode/deepseek-v4-pro',            name: 'Madhav',               tag: 'Madhav',    color: '#F59E0B', desc: 'The supreme intelligence. Unrivalled reasoning, deep analysis, and creative mastery.', kali: false, caps: ['research', 'code'] },
  { id: 'groq/llama-3.1-8b',                   name: 'Arjun',                tag: 'Arjun',     color: '#10B981', desc: 'The swift warrior. Blazing fast responses, lightweight and razor-precise.', kali: false, caps: ['speed'] },
]

export function workspaceModel(value) {
  return MODELS.find(item=>item.id===value || item.tag.toLowerCase()===value?.toLowerCase()) || MODELS[0]
}
