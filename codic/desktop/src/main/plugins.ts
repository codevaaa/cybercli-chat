import { plugins, type Plugin, type PluginResult } from '../shared/plugins.js'

const maxBytes = 2 * 1024 * 1024
const segment = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const clean = (value: unknown) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, 320) : ''

function endpoint(plugin: Plugin, query: string) {
  const parts = query.split('/')
  if (plugin.category === 'Repositories') {
    if (parts.length < 2 || parts.length > (plugin.id === 'github' ? 2 : 6) || !parts.every(part => segment.test(part))) {
      throw new Error('Enter the public project path, for example ' + plugin.example + '.')
    }
    return plugin.id === 'github'
      ? '/repos/' + query + '/issues?state=open&per_page=6'
      : '/api/v4/projects/' + encodeURIComponent(query) + '/issues?state=opened&per_page=6'
  }
  const scoped = plugin.id === 'npm' && parts.length === 2 && parts[0].startsWith('@') && segment.test(parts[0].slice(1)) && segment.test(parts[1])
  if (!scoped && !segment.test(query)) throw new Error('Enter a package name, for example ' + plugin.example + '.')
  switch (plugin.id) {
    case 'npm': return '/' + query.replace('/', '%2f') + '/latest'
    case 'pypi': return '/pypi/' + query + '/json'
    case 'crates': return '/api/v1/crates/' + query
    case 'rubygems': return '/api/v1/gems/' + query + '.json'
  }
}

async function readLimited(response: Response): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  const reader = response.body?.getReader()
  if (!reader) throw new Error('The service returned an empty response.')
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > maxBytes) throw new Error('The service returned more than 2 MB. Try a smaller project or package.')
      chunks.push(Buffer.from(value))
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

function entries(plugin: Plugin, response: unknown, query: string): string[] {
  if (plugin.category === 'Repositories' && Array.isArray(response)) {
    return response.slice(0, 6).map(item => {
      const number = plugin.id === 'github' ? item?.number : item?.iid
      if (!Number.isSafeInteger(number) || !clean(item?.title)) throw new Error('The service returned an invalid issue.')
      return (plugin.id === 'github' && item.pull_request ? 'PR #' : 'Issue #') + number + ' · ' + clean(item.title)
    })
  }
  if (isRecord(response)) {
    const pkg = plugin.id === 'pypi' ? response.info : plugin.id === 'crates' ? response.crate : response
    if (isRecord(pkg) && plugin.category === 'Packages') {
      const version = clean(plugin.id === 'crates' ? pkg.max_version : pkg.version)
      const info = clean(plugin.id === 'pypi' ? pkg.summary : plugin.id === 'rubygems' ? pkg.info : pkg.description)
      if (version) return [query + ' · ' + version, ...(info ? [info] : [])]
    }
  }
  throw new Error('The service returned an unexpected response.')
}

/** User-triggered metadata lookup. No files, account tokens, project context or executable code. */
export async function lookupPlugin(id: unknown, input: unknown, installed: unknown, request = fetch): Promise<PluginResult> {
  const plugin = plugins.find(p => p.id === id)
  if (!plugin || !isRecord(installed) || installed[plugin.id] !== true) throw new Error('Enable this plugin in Settings before using it.')
  if (typeof input !== 'string' || input.length > 214) throw new Error('Enter a shorter project or package name.')
  const query = input.trim()
  const url = 'https://' + plugin.host + endpoint(plugin, query)
  try {
    const response = await request(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Codic-Desktop (https://www.cybermindcli.info/codic)' },
      redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      if (response.status === 404) throw new Error('No public result found. Check the name and try again.')
      if ([403, 429].includes(response.status)) throw new Error('Access denied or request limit reached. Try again later.')
      throw new Error(plugin.title + ' returned HTTP ' + response.status + '.')
    }
    return { query, entries: entries(plugin, await readLimited(response), query) }
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The service did not return valid JSON.')
    if (error instanceof TypeError || error instanceof DOMException) throw new Error('Could not reach ' + plugin.host + '. Check your connection and retry.')
    throw error
  }
}
