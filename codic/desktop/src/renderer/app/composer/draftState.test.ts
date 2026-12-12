import {describe, expect, it} from 'vitest'
import {DraftStore} from './draftState'

describe('draft selections',()=>{
  it('isolates two new chats, projects and threads, including Windows paths',()=>{
    const store = new DraftStore()
    const first = 'new:tab-1:C:/one'
    store.write(first,'goal','Do this')
    store.write(first,'files',files=>[...files,{name:'todo.txt',path:'C:/one/todo.txt'}])
    store.write('thread-a','cap','10')
    expect(store.read('new:tab-2:C:/one').goal).toBe('')
    expect(store.read('new:tab-1:C:/two').files).toEqual([])
    store.retain(new Set(['tab-1']), new Set(['thread-a']))
    expect(store.read(first).files).toHaveLength(1)
    expect(store.read('thread-a').cap).toBe('10')
    store.retain(new Set(), new Set())
    expect(store.read(first).goal).toBe('')
    expect(store.read('thread-a').cap).toBe('')
  })
  it('notifies subscribers only when a draft field changes',()=>{
    const store = new DraftStore()
    let n=0
    const unsubscribe=store.subscribe(()=>n++)
    store.write('thread','model','auto')
    store.write('thread','model','auto')
    unsubscribe()
    store.write('thread','plan',v=>!v)
    expect(n).toBe(1)
    expect(store.read('thread').plan).toBe(true)
  })
})
