export const petShapes = ['bot','octopus','owl','sprout'] as const
export type PetShape = typeof petShapes[number]
export interface Pet { id:string; name:string; variant:PetShape; color:string }
export interface PetLibrary { selected:string; custom:Pet[] }
export const builtInPets: (Pet & {description:string})[] = [
  {id:'codi', name:'Codi', variant:'bot', color:'#668aff', description:'A coding companion with a tiny laptop.'},
  {id:'inky', name:'Inky', variant:'octopus', color:'#aa78ef', description:'Eight arms for busy projects.'},
  {id:'ember', name:'Ember', variant:'owl', color:'#f59548', description:'A watchful owl for late reviews.'},
  {id:'pippin', name:'Pippin', variant:'sprout', color:'#69c798', description:'A little greenery for your desk.'},
]
export const defaultLibrary:PetLibrary = {selected:'codi',custom:[]}
export const maxCustomPets = 8
export const findPet = (library:PetLibrary) => [...builtInPets,...library.custom].find(p=>p.id===library.selected)

export function validateLibrary(value:unknown):PetLibrary {
  const input = value as Partial<PetLibrary> | null
  if (!input || !Array.isArray(input.custom) || input.custom.length>maxCustomPets || typeof input.selected!=='string') throw new Error('Invalid pet library.')
  const ids = new Set<string>()
  const custom = input.custom.map(p=>{
    if (!p || typeof p.id!=='string' || !/^custom-[a-zA-Z0-9-]{1,48}$/.test(p.id) || ids.has(p.id)) throw new Error('Invalid custom pet ID.')
    if (typeof p.name!=='string' || !p.name.trim() || p.name.length>32 || /[\x00-\x1f]/.test(p.name)) throw new Error('Give your pet a name of up to 32 characters.')
    if (!petShapes.includes(p.variant) || typeof p.color!=='string' || !/^#[0-9a-f]{6}$/i.test(p.color)) throw new Error('Choose a pet and color.')
    ids.add(p.id)
    return {id:p.id, name:p.name.trim(), variant:p.variant, color:p.color}
  })
  const library = {selected:input.selected,custom}
  if (library.selected!=='none' && !findPet(library)) throw new Error('Choose a pet in this library.')
  return library
}
