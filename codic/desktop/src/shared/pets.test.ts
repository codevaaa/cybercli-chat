import { expect, it } from 'vitest'
import { builtInPets, defaultLibrary, findPet, maxCustomPets, validateLibrary } from './pets'

const pet = { id:'custom-blue', name:'  Blue ', color:'#2864FF', variant:'octopus' }
it('restores built-in and custom companions, including the controls-only mode', () => {
  expect(findPet(defaultLibrary)).toEqual(builtInPets[0])
  expect(findPet(validateLibrary({selected:'none',custom:[]}))).toBeUndefined()
  for (const p of builtInPets) expect(findPet(validateLibrary({selected:p.id,custom:[]}))).toEqual(p)
  expect(findPet(validateLibrary({selected:pet.id,custom:[{...pet,extra:true}]}))).toEqual({...pet,name:'Blue'})
})
it('rejects invalid persisted libraries before changing the selection', () => {
  for (const custom of [[pet,pet],Array.from({length:maxCustomPets+1},(_,i)=>({...pet,id:'custom-'+i})),
    ...[{name:''},{name:'a\n'},{name:'x'.repeat(33)},{id:'codi'},{variant:'cat'},{color:'url(test)'}].map(change=>[{...pet,...change}])]) {
    expect(()=>validateLibrary({selected:'none',custom})).toThrow()
  }
  for(const obj of [undefined,{},null,{selected:pet.id,custom:[]}]) expect(()=>validateLibrary(obj)).toThrow()
})
