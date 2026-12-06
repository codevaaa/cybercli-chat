import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { GithubClient, GithubTokenStore, isPlausibleToken } from './githubClient.js'

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })
const fail = (status: number) => ({ ok: false, status, json: async () => ({}) })

describe('GithubClient', () => {
  it('requires a token', async () => {
    const client = new GithubClient(() => null, async () => ok([]))
    await expect(client.listPulls('acme', 'app')).rejects.toThrow('Connect GitHub')
    expect(await client.connection()).toEqual({ connected: false, login: null })
  })

  it('lists pull requests with bearer auth and maps state', async () => {
    const seen: Array<{ url: string; auth: string }> = []
    const client = new GithubClient(() => 'ghp_abcdefghijklmnopqrstuvwxyz', async (url, init) => {
      seen.push({ url, auth: init.headers.Authorization })
      return ok([
        { number: 4, title: 'Fix', state: 'open', draft: true, user: { login: 'sam' }, updated_at: '2026-01-01', html_url: 'https://github.com/acme/app/pull/4', head: { ref: 'fix' }, base: { ref: 'main' } },
        { number: 3, title: 'Done', state: 'closed', merged_at: '2026-01-01', user: { login: 'lee' }, head: {}, base: {} },
      ])
    })
    const pulls = await client.listPulls('acme', 'app', 'all')
    expect(seen[0].url).toContain('/repos/acme/app/pulls?state=all')
    expect(seen[0].auth).toBe('Bearer ghp_abcdefghijklmnopqrstuvwxyz')
    expect(pulls.map((p) => [p.number, p.state, p.draft])).toEqual([[4, 'open', true], [3, 'merged', false]])
  })

  it('loads pull detail with files', async () => {
    const client = new GithubClient(() => 'tok_abcdefghijklmnopqrstuvwxyz', async (url) => url.endsWith('/files?per_page=100')
      ? ok([{ filename: 'a.ts', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1 @@' }])
      : ok({ number: 9, title: 'T', state: 'open', body: 'Body', additions: 2, deletions: 1, changed_files: 1, mergeable: true, user: { login: 'x' }, head: { ref: 'h' }, base: { ref: 'b' } }))
    const detail = await client.getPull('acme', 'app', 9)
    expect(detail).toMatchObject({ number: 9, body: 'Body', changedFiles: 1, mergeable: true })
    expect(detail.files[0]).toMatchObject({ filename: 'a.ts', additions: 2 })
  })

  it('explains HTTP failures and rejects unsafe names', async () => {
    const client = new GithubClient(() => 'tok_abcdefghijklmnopqrstuvwxyz', async () => fail(401))
    await expect(client.listPulls('acme', 'app')).rejects.toThrow('rejected the token')
    await expect(client.listPulls('acme/../x', 'app')).rejects.toThrow('not valid')
    await expect(client.getPull('acme', 'app', 0)).rejects.toThrow('not valid')
  })
})

describe('GithubTokenStore', () => {
  const fakeCrypto = { available: () => true, encrypt: (t: string) => Buffer.from(t.split('').reverse().join('')), decrypt: (b: Buffer) => b.toString().split('').reverse().join('') }
  it('round trips encrypted and clears', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'codic-gh-'))
    try {
      const store = new GithubTokenStore(path.join(dir, 'gh.bin'), fakeCrypto)
      expect(store.get()).toBeNull()
      store.set('ghp_secretvalue1234567890')
      expect(store.get()).toBe('ghp_secretvalue1234567890')
      store.clear()
      expect(store.get()).toBeNull()
      expect(() => new GithubTokenStore(path.join(dir, 'x'), { ...fakeCrypto, available: () => false }).set('abc')).toThrow('Secure storage')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
  it('checks plausible tokens', () => {
    expect(isPlausibleToken('ghp_abcdefghijklmnopqrstuvwxyz')).toBe(true)
    expect(isPlausibleToken('short')).toBe(false)
    expect(isPlausibleToken('has space has space has space')).toBe(false)
  })
})
