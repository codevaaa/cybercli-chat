export const MODELS = [
  { id:'codeva/abhimanyu', name:'Abhimanyu (Default)', tag:'Abhimanyu', color:'#EC4899', desc:'General chat and writing', paid:false, caps:['Writing','Chat'] },
  { id:'codeva/arjun', name:'Arjun', tag:'Arjun', color:'#10B981', desc:'Quick questions and short summaries', paid:false, caps:['Summaries','Chat'] },
  { id:'codeva/ravan', name:'Ravan', tag:'Ravan', color:'#EF4444', desc:'Coding and debugging', paid:true, caps:['code','Debugging'] },
  { id:'codeva/madhav', name:'Madhav', tag:'Madhav', color:'#F59E0B', desc:'Analysis and research', paid:true, caps:['research','Analysis'] },
  { id:'codeva/yudhishthir', name:'Yudhishthir', tag:'Yudhishthir', color:'#9C89FF', desc:'Careful review and fact checking', paid:true, caps:['Review','Analysis'] },
  { id:'codeva/chanakya', name:'Chanakya', tag:'Chanakya', color:'#E05E36', desc:'Strategy and complex planning', paid:true, caps:['Strategy','Planning'] },
]

export function workspaceModel(value) {
  return MODELS.find(item=>item.id===value || item.tag.toLowerCase()===value?.toLowerCase()) || MODELS[0]
}
