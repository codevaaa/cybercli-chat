import { expect, it } from 'vitest'
import { DraftRecovery } from './draftRecovery'

const vault = {
  encryptString: (s: string) => Buffer.from(s).reverse(),
  decryptString: (data: Buffer) => Buffer.from(data).reverse().toString(),
}
it('binds the ticket and recovery to the window and account, then consumes once', () => {
  const drafts = new DraftRecovery(vault)
  const ticket = drafts.begin(1, 'first')
  drafts.save(2, ticket, 'wrong')
  drafts.save(1, 'wrong', 'wrong')
  expect(drafts.available(1, 'first')).toBe(false)
  drafts.save(1, ticket, 'draft')
  drafts.save(1, ticket, 'replay')
  expect(drafts.take(1, 'second', false)).toBeNull()
  expect(drafts.take(2, 'first', false)).toBeNull()
  expect(drafts.take(1, 'first', false)).toBe('draft')
  expect(drafts.take(1, 'first', false)).toBeNull()
})
it('expires both tickets and drafts and erases ciphertext on explicit logout', () => {
  let now = 0
  const data = Buffer.from('secret')
  const drafts = new DraftRecovery({ ...vault, encryptString: () => data }, () => now)
  const ticket = drafts.begin(1, 'a')
  now += 5000
  drafts.save(1, ticket, 'too late')
  expect(drafts.available(1, 'a')).toBe(false)
  drafts.save(2, drafts.begin(2, 'b'), 'draft')
  now += 1800000
  expect(drafts.available(2, 'b')).toBe(false)
  expect(data.every(b => b === 0)).toBe(true)
  drafts.save(3, drafts.begin(3, 'a'), 'draft')
  drafts.sweep(true)
  expect(drafts.available(3, 'a')).toBe(false)
})
it('rejects bad captures, excessive windows, discard and unavailable OS storage', () => {
  const drafts = new DraftRecovery(vault)
  expect(drafts.begin(1, undefined)).toBeUndefined()
  for (const value of [false, ' ', 'x'.repeat(64001)]) {
    drafts.save(1, drafts.begin(1, 'a'), value)
    expect(drafts.available(1, 'a')).toBe(false)
  }
  for (let i=0; i<16; i++) drafts.save(i, drafts.begin(i,'a'), 'draft')
  expect(drafts.begin(16,'a')).toBeUndefined()
  expect(drafts.take(1, 'a', true)).toBeNull()
  expect(drafts.available(1, 'a')).toBe(false)
  const fail = () => { throw Error('locked') }
  const locked = new DraftRecovery({ ...vault, encryptString: fail })
  locked.save(1, locked.begin(1, 'a'), 'text')
  expect(locked.available(1, 'a')).toBe(false)
  const changed = new DraftRecovery({ ...vault, decryptString: fail })
  changed.save(1, changed.begin(1, 'a'), 'text')
  expect(changed.take(1,'a',false)).toBeNull()
})
