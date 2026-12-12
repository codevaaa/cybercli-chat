export function namedProfile(id:unknown):id is string {
  return typeof id==='string' && /^profile-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
}
export function browserProfile(id:unknown):id is string {
  return id==='default'||id==='private'||namedProfile(id)
}
export function profileNames(value:unknown):value is Record<string,string> {
  if(!value || typeof value!=='object'||Array.isArray(value)) return false
  const items=Object.entries(value)
  return items.length<=12 && items.every(([id,name])=>namedProfile(id) &&
    typeof name==='string' && name.length<=32 && !!name.trim() && !/[\x00-\x1f]/.test(name))
}
export function sessionPartition(generation:number,profile:string,serial:number) {
  if(!browserProfile(profile)) throw new Error('Choose a valid browser profile.')
  return 'codic-browser-'+generation+'-'+(profile==='private'?'private-'+serial:profile)
}
