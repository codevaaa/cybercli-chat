import type { CodicUpdateCheck } from '../shared/contracts.js'

export function updateRecovery(error: unknown) {
  const { code, message } = error && typeof error === 'object'
    ? error as { code?: unknown; message?: unknown } : {}
  const details = typeof message === 'string' ? message : ''
  if (code === 'ERR_UPDATER_INVALID_SIGNATURE') return 'Codic could not verify the installer publisher. Keep your current version and contact support.'
  if (code === 'ERR_CHECKSUM_MISMATCH' || /checksum mismatch/i.test(details)) return 'The download failed its integrity check. Keep your current version and check for updates again in Settings.'
  if (code === 'ENOSPC' || /\bENOSPC\b|no space left on device/i.test(details)) return 'There is not enough disk space for the update. Free some space, then check for updates again in Settings.'
  if (code === 'ERR_CODIC_RELEASE_CHANGED') return 'The downloaded release does not match the catalog. Keep your current version and check for updates again in Settings.'
  return null
}

export function acceptsDownload(state: Pick<CodicUpdateCheck, 'canAutoUpdate' | 'phase' | 'latestVersion'>, verified: boolean, version: string) {
  return verified && state.canAutoUpdate && state.phase === 'downloading' && !!version && version === state.latestVersion
}

// Updater errors can include the download URL and response body. Keep those out of notifications.
export function updateFailureMessage(phase: CodicUpdateCheck['phase'], retryIn: number | null) {
  const failure = phase === 'downloading' ? 'The update download failed.'
    : phase === 'downloaded' ? 'The update installation failed.' : 'The update check failed.'
  return retryIn
    ? `${failure} Codic will check again in ${Math.round(retryIn / 1000)} seconds.`
    : `${failure} Check for updates again in Settings.`
}

export type CodicReleaseCatalog = {
  windows?: { available?: unknown; filename?: unknown; signed?: unknown; version?: unknown; sha512?: unknown; rollout?: unknown }
}

export type CodicUpdateFeedReadiness = {
  ready: boolean
  version: string | null
  sha512: string | null
  filename?: string
  rolloutPercentage?: number
}

function rolloutPercentage(value: unknown): number | undefined {
  if (value === undefined) return undefined // legacy general availability
  const {state, percentage} = (value ?? {}) as { state?: unknown; percentage?: unknown }
  if (state === 'general' && percentage === 100) return 100
  if (state === 'staged' && typeof percentage === 'number' && Number.isInteger(percentage) && percentage > 0 && percentage < 100) return percentage
  return 0
}

// An installation already eligible at the earlier percentage remains eligible
// as a cohort grows. After a reduction, let the updater reevaluate membership.
export function stillEligible(previous: CodicUpdateFeedReadiness, current: CodicUpdateFeedReadiness) {
  return previous.ready && current.ready && !!previous.sha512 && previous.sha512 === current.sha512 &&
    previous.filename === current.filename && previous.version === current.version && (current.rolloutPercentage ?? 100) >= (previous.rolloutPercentage ?? 100)
}

/** Only the top-level publisher entry is used by electron-updater's NSIS verifier. */
export function hasTrustedUpdatePublisher(configText: string): boolean {
  const lines = configText.split(/\r?\n/)
  const definitions = lines.filter(line => /^publisherName\s*:/.test(line))
  if (definitions.length !== 1) return false
  const valid = (raw: string) => {
    const text = raw.replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2').trim()
    return /[\p{L}]/u.test(text) && !/^(?:null|false|true|yes|no|on|off|~)$/i.test(text) && !/^[\[\]{}#!&*|>]/.test(text)
  }
  const inline = definitions[0].replace(/^publisherName\s*:/, '').trim()
  if (inline) return valid(inline)
  const names = []
  for (const line of lines.slice(lines.indexOf(definitions[0]) + 1)) {
    if (!line.trim() || /^\s*#/.test(line)) continue
    if (!/^\s/.test(line)) break
    const entry = /^\s+-\s+(.+)$/.exec(line)
    if (!entry) return false
    names.push(entry[1])
  }
  return names.length > 0 && names.every(valid)
}

const isVersion = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 96 &&
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(value) &&
  value.split('-')[0].split('.').every(part => Number.isSafeInteger(Number(part)))

const isSha512 = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(value) && Buffer.from(value, 'base64').toString('base64') === value

export function inspectCodicUpdateCatalog(catalog: CodicReleaseCatalog): CodicUpdateFeedReadiness {
  const release = catalog?.windows
  const percentage = rolloutPercentage(release?.rollout)
  if (percentage === 0) return {ready:false, version:null, sha512:null, rolloutPercentage:0}
  const version = release?.available === true && isVersion(release.version) ? release.version : null
  const filename = release?.filename
  const validName = typeof filename === 'string' && /^[a-zA-Z0-9_-][a-zA-Z0-9._ -]{0,155}\.exe$/i.test(filename) && !filename.includes('..')
  const sha512 = isSha512(release?.sha512) ? release.sha512 : null
  return {
    ...(validName ? {filename} : {}),
    ready: (filename === undefined || validName) && version !== null && release?.signed === true && sha512 !== null,
    version, sha512, ...(percentage === undefined ? {} : {rolloutPercentage:percentage}),
  }
}

// Limit the decoded stream too, even when a proxy strips Content-Length.
// The existing desktop scheduler retries transient errors with backoff.
async function readCatalog(response: Response): Promise<CodicReleaseCatalog | null> {
  const limit = 64 * 1024
  const reader = response.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder('utf-8', { fatal:true })
  let size = 0
  let text = ''
  try {
    if (Number(response.headers.get('content-length')) > limit) return null
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(text + decoder.decode())
      size += value.byteLength
      if (size > limit) return null
      text += decoder.decode(value, {stream:true})
    }
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function fetchCodicUpdateFeedReadiness(
  catalogUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<CodicUpdateFeedReadiness> {
  const request=()=>fetcher(catalogUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(14_000),
    redirect: 'error',
  })
  // Normalize network and body timeouts so the desktop scheduler retries them.
  const response = await request().catch(error=>{
    if(error?.name==='TimeoutError' || error?.name==='AbortError'){
      throw Object.assign(new Error('Release catalog timed out.'),{statusCode:408})
    }
    throw error
  })
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw Object.assign(new Error(`Release catalog request failed (${response.status}).`), { statusCode: response.status })
  }
  // A proxy or host can return an HTML challenge or a JSON error with HTTP
  // 200. Neither indicates that there is no release. Retry without exposing
  // upstream response text to the desktop or treating it as a manifest.
  const catalog = await readCatalog(response)
  if (!catalog || typeof catalog.windows?.available !== 'boolean' ||
      (catalog.windows.available && (!isVersion(catalog.windows.version) ||
        (catalog.windows.signed === true && !isSha512(catalog.windows.sha512))))) {
    throw Object.assign(new Error('The release service returned an invalid catalog.'), { statusCode: 502 })
  }
  return inspectCodicUpdateCatalog(catalog)
}

/** Ignore prerelease installers for the stable desktop channel. */
export function isNewStableVersion(candidate: string | null, current: string): boolean {
  if (!isVersion(candidate) || !/^\d+\.\d+\.\d+$/.test(candidate) || !isVersion(current)) return false
  const parts = candidate.split('.').map(Number)
  const installed = current.split('-')[0].split('.').map(Number)
  if (![...parts, ...installed].every(Number.isSafeInteger)) return false
  for (let i = 0; i < 3; i++) if (parts[i] !== installed[i]) return parts[i] > installed[i]
  return current.includes('-')
}

export function matchesUpdateManifest(catalog: CodicUpdateFeedReadiness, info: {
  version: string; stagingPercentage?: number; files?: readonly { url: string; sha512: string }[]
}): boolean {
  const file = info.files?.[0]
  if ((catalog.rolloutPercentage ?? 100) !== (info.stagingPercentage ?? 100)) return false
  return catalog.ready && info.version === catalog.version && info.files?.length === 1 &&
    !!file && (!catalog.filename || catalog.filename === file.url) && /^[a-zA-Z0-9._ -]+\.exe$/i.test(file.url) && !file.url.includes('..') && file.sha512 === catalog.sha512
}

/** One timer per installation, regardless of how many workspaces are open. */
export function startUpdateSchedule(check: () => void) {
  const launch = setTimeout(check, 4_000)
  const interval = setInterval(check, 6 * 60 * 60_000)
  launch.unref?.()
  interval.unref?.()
  return () => {
    clearTimeout(launch)
    clearInterval(interval)
  }
}

export function mayRestartWhenIdle(input: {
  enabled: boolean; idleSeconds: number; activeRuns: number; terminals: number; windowsVisible: boolean
}) {
  return input.enabled && input.idleSeconds >= 900 && input.activeRuns === 0 &&
    input.terminals === 0 && !input.windowsVisible
}
