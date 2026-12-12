import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export interface PullSummary {
  number: number
  title: string
  state: 'open' | 'closed' | 'merged'
  draft: boolean
  author: string
  updatedAt: string
  url: string
  headRef: string
  baseRef: string
}

export interface PullFile { filename: string; status: string; additions: number; deletions: number; patch: string | null }

export interface PullDetail extends PullSummary {
  body: string
  additions: number
  deletions: number
  changedFiles: number
  mergeable: boolean | null
  files: PullFile[]
}

export interface GithubConnection { connected: boolean; login: string | null }

type FetchLike = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>
type Rec = Record<string, any>

const API = 'https://api.github.com'
const NAME = /^[\w.-]{1,100}$/

/** Encrypted-at-rest token file. `encrypt` and `decrypt` come from Electron safeStorage in production. */
export class GithubTokenStore {
  constructor(private readonly file: string, private readonly crypto: { available(): boolean; encrypt(text: string): Buffer; decrypt(data: Buffer): string }) {}

  get(): string | null {
    try {
      if (!existsSync(this.file) || !this.crypto.available()) return null
      return this.crypto.decrypt(readFileSync(this.file)) || null
    } catch { return null }
  }

  set(token: string): void {
    if (!this.crypto.available()) throw new Error('Secure storage is not available on this device, so the token was not saved.')
    mkdirSync(path.dirname(this.file), { recursive: true })
    writeFileSync(this.file, this.crypto.encrypt(token), { mode: 0o600 })
  }

  clear(): void {
    try { unlinkSync(this.file) } catch { /* already gone */ }
  }
}

export const isPlausibleToken = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_\-.]{20,255}$/.test(token.trim())

function explain(status: number): string {
  if (status === 401) return 'GitHub rejected the token. Reconnect with a new token in Settings > Git.'
  if (status === 403) return 'GitHub denied the request. The token may lack access or the rate limit was reached.'
  if (status === 404) return 'GitHub could not find that repository or pull request. Check the token has access to it.'
  return `GitHub returned HTTP ${status}.`
}

const stateOf = (pull: Rec): PullSummary['state'] => (pull.merged_at || pull.merged ? 'merged' : pull.state === 'closed' ? 'closed' : 'open')

const summarize = (pull: Rec): PullSummary => ({
  number: Number(pull.number),
  title: String(pull.title ?? ''),
  state: stateOf(pull),
  draft: Boolean(pull.draft),
  author: String(pull.user?.login ?? ''),
  updatedAt: String(pull.updated_at ?? ''),
  url: String(pull.html_url ?? ''),
  headRef: String(pull.head?.ref ?? ''),
  baseRef: String(pull.base?.ref ?? ''),
})

export class GithubClient {
  constructor(private readonly getToken: () => string | null, private readonly fetchFn: FetchLike = fetch as unknown as FetchLike) {}

  private async get(pathname: string): Promise<unknown> {
    const token = this.getToken()
    if (!token) throw new Error('Connect GitHub in Settings > Git to see pull requests.')
    let response: Awaited<ReturnType<FetchLike>>
    try {
      response = await this.fetchFn(`${API}${pathname}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'Codic-Desktop' },
        signal: AbortSignal.timeout(20_000),
      })
    } catch {
      throw new Error('Could not reach GitHub. Check your connection and try again.')
    }
    if (!response.ok) throw new Error(explain(response.status))
    return response.json()
  }

  async connection(): Promise<GithubConnection> {
    if (!this.getToken()) return { connected: false, login: null }
    const user = await this.get('/user') as Rec
    return { connected: true, login: typeof user.login === 'string' ? user.login : null }
  }

  async listPulls(owner: string, repo: string, state: 'open' | 'closed' | 'all' = 'open'): Promise<PullSummary[]> {
    if (!NAME.test(owner) || !NAME.test(repo)) throw new Error('That repository name is not valid.')
    const safeState = state === 'closed' || state === 'all' ? state : 'open'
    const list = await this.get(`/repos/${owner}/${repo}/pulls?state=${safeState}&sort=updated&direction=desc&per_page=50`)
    return Array.isArray(list) ? list.map((p) => summarize(p as Rec)) : []
  }

  async getPull(owner: string, repo: string, number: number): Promise<PullDetail> {
    if (!NAME.test(owner) || !NAME.test(repo) || !Number.isInteger(number) || number < 1) throw new Error('That pull request is not valid.')
    const [pull, files] = await Promise.all([
      this.get(`/repos/${owner}/${repo}/pulls/${number}`) as Promise<Rec>,
      this.get(`/repos/${owner}/${repo}/pulls/${number}/files?per_page=100`),
    ])
    return {
      ...summarize(pull),
      body: String(pull.body ?? ''),
      additions: Number(pull.additions ?? 0),
      deletions: Number(pull.deletions ?? 0),
      changedFiles: Number(pull.changed_files ?? 0),
      mergeable: typeof pull.mergeable === 'boolean' ? pull.mergeable : null,
      files: Array.isArray(files)
        ? files.map((f: Rec) => ({ filename: String(f.filename), status: String(f.status), additions: Number(f.additions ?? 0), deletions: Number(f.deletions ?? 0), patch: typeof f.patch === 'string' ? f.patch : null }))
        : [],
    }
  }
}
