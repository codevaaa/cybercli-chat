import { getR2PublicUrl, isR2Available, r2FileExists } from './r2Service.js'

const PLATFORM_RELEASES = {
  windows: {
    filenameEnv: 'CODEVA_CODIC_WINDOWS_FILENAME',
    versionEnv: 'CODEVA_CODIC_WINDOWS_VERSION',
    sha256Env: 'CODEVA_CODIC_WINDOWS_SHA256',
    sha512Env: 'CODEVA_CODIC_WINDOWS_SHA512',
    sizeEnv: 'CODEVA_CODIC_WINDOWS_SIZE',
    urlEnv: 'CODEVA_CODIC_WINDOWS_URL',
    signedEnv: 'CODEVA_CODIC_WINDOWS_SIGNED',
    arch: 'x64',
  },
  macos: {
    filenameEnv: 'CODEVA_CODIC_MACOS_FILENAME',
    versionEnv: 'CODEVA_CODIC_MACOS_VERSION',
    sha256Env: 'CODEVA_CODIC_MACOS_SHA256',
    sizeEnv: 'CODEVA_CODIC_MACOS_SIZE',
    urlEnv: 'CODEVA_CODIC_MACOS_URL',
    signedEnv: 'CODEVA_CODIC_MACOS_SIGNED',
    notarizedEnv: 'CODEVA_CODIC_MACOS_NOTARIZED',
    arch: 'universal',
  },
  linux: {
    filenameEnv: 'CODEVA_CODIC_LINUX_FILENAME',
    versionEnv: 'CODEVA_CODIC_LINUX_VERSION',
    sha256Env: 'CODEVA_CODIC_LINUX_SHA256',
    sizeEnv: 'CODEVA_CODIC_LINUX_SIZE',
    urlEnv: 'CODEVA_CODIC_LINUX_URL',
    signedEnv: 'CODEVA_CODIC_LINUX_SIGNED',
    arch: 'x64',
  },
}

for (const arch of ['x64', 'arm64']) {
  const prefix = 'CODEVA_CODIC_MACOS_' + arch.toUpperCase() + '_'
  PLATFORM_RELEASES['macos-' + arch] = {
    arch,
    filenameEnv: prefix + 'FILENAME', versionEnv: prefix + 'VERSION',
    sizeEnv: prefix + 'SIZE', sha256Env: prefix + 'SHA256', urlEnv: prefix + 'URL',
    signedEnv: prefix + 'SIGNED', notarizedEnv: prefix + 'NOTARIZED',
  }
}

const releaseVersionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const releaseSha512Pattern = /^[A-Za-z0-9+/]{86}==$/

function releaseFilename(platform, config) {
  const filename = process.env[config.filenameEnv]?.trim() || ''
  if (!/^[A-Za-z0-9._ -]{1,160}$/.test(filename) || filename.includes('..')) {
    return null
  }
  return filename
}

function requirePublicHttpsUrl(value, platform) {
  const url = new URL(value)
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase()
  const ipLiteral = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')
  const localHost = hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || hostname.endsWith('.lan')
    || hostname.endsWith('.home.arpa')
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || ipLiteral || localHost) {
    throw new Error('Codic ' + platform + ' release URL must use a public HTTPS hostname')
  }
  return url.href
}

function releaseUrl(platform, config) {
  const value = process.env[config.urlEnv]
  return value ? requirePublicHttpsUrl(value, platform) : null
}

// An omitted setting preserves the existing feed. An invalid explicit value
// must never accidentally promote a candidate to every installation.
export function windowsRollout() {
  const raw = process.env.CODEVA_CODIC_WINDOWS_ROLLOUT_PERCENT?.trim() ?? '100'
  const percentage = /^(?:[1-9]\d?|100)$/.test(raw) ? Number(raw) : 0
  return { state: percentage === 100 ? 'general' : percentage ? 'staged' : 'paused', percentage }
}

export async function codicPlatformArtifact(platform) {
  const config = PLATFORM_RELEASES[platform]
  if (!Object.hasOwn(PLATFORM_RELEASES, platform) || process.env.CODEVA_CODIC_PUBLIC_RELEASE !== 'true') return null
  const rollout = platform === 'windows' ? windowsRollout() : null
  if (rollout?.state === 'paused') return null
  // These are explicit publisher attestations, populated only after OS verification.
  if (process.env[config.signedEnv] !== 'true') return null
  if (config.notarizedEnv && process.env[config.notarizedEnv] !== 'true') return null

  const filename = releaseFilename(platform, config)
  if (!filename) return null
  const sha256 = process.env[config.sha256Env]?.toLowerCase() || ''
  const version = process.env[config.versionEnv]?.trim() || ''
  const configuredSize = process.env[config.sizeEnv]?.trim() || ''
  const size = configuredSize ? Number(configuredSize) : 0
  if (!/^[a-f0-9]{64}$/.test(sha256) || !releaseVersionPattern.test(version)) return null
  if (!/^\d+$/.test(configuredSize) || !Number.isSafeInteger(size) || size <= 0) return null
  const names = platform === 'windows' ? ['Codic Setup ' + version + '.exe']
    : platform === 'linux' ? ['Codic-' + version + '.AppImage', 'Codic-' + version + '-x64.AppImage']
    : ['Codic-' + version + '-' + config.arch + '.dmg']
  if (!names.includes(filename)) return null

  const sha512Value = config.sha512Env ? process.env[config.sha512Env]?.trim() || '' : ''
  const sha512 = releaseSha512Pattern.test(sha512Value) && Buffer.from(sha512Value, 'base64').length === 64
    ? sha512Value
    : null

  if (platform === 'windows' && !sha512) return null

  let url
  try {
    url = releaseUrl(platform, config)
    if (!url) {
      if (!process.env.R2_PUBLIC_URL || !isR2Available() || !await r2FileExists(filename)) return null
      url = requirePublicHttpsUrl(getR2PublicUrl(encodeURIComponent(filename)), platform)
    }
  } catch {
    return null
  }

  let response
  let checkedUrl = url
  const reachabilitySignal = AbortSignal.timeout(8000)
  try {
    // Validate every redirect before requesting it. `redirect: 'follow'` could
    // otherwise make the backend issue a request to a private or non-HTTPS URL.
    for (let redirects = 0; redirects <= 4; redirects += 1) {
      response = await fetch(checkedUrl, { method: 'HEAD', redirect: 'manual', signal: reachabilitySignal })
      const status = Number(response.status || 0)
      if (status < 300 || status >= 400) break
      const location = response.headers?.get?.('location')
      if (!location || redirects === 4) return null
      checkedUrl = requirePublicHttpsUrl(new URL(location, checkedUrl).href, platform)
    }
  } catch {
    return null
  }
  if (!response.ok) return null
  const contentLengthHeader = String(response.headers?.get?.('content-length') || '').trim()
  if (size > 0 && contentLengthHeader && (!/^\d+$/.test(contentLengthHeader) || Number(contentLengthHeader) !== size)) return null

  return {
    filename,
    ...(rollout ? { rollout } : {}),
    version,
    platform,
    arch: config.arch,
    signed: process.env[config.signedEnv] === 'true',
    ...(config.notarizedEnv ? { notarized: process.env[config.notarizedEnv] === 'true' } : {}),
    sha256,
    sha512: platform === 'windows' ? sha512 : null,
    size: Number.isSafeInteger(size) && size > 0 ? size : null,
    url,
  }
}

export async function codicReleaseCatalog() {
  const platforms = Object.keys(PLATFORM_RELEASES)
  const releases = await Promise.all(platforms.map(async platform => [platform, await codicPlatformArtifact(platform)]))
  // Preserve the existing three-platform response for deployments without split Mac builds.
  const visible = releases.filter(([platform, release]) => !platform.startsWith('macos-') || release)
  const catalog = Object.fromEntries(visible.map(([platform, release]) => [
    platform,
    release
      ? { ...release, available: true, url: '/api/v1/downloads/codic/' + platform }
      : { platform, arch: PLATFORM_RELEASES[platform].arch, available: false, signed: false },
  ]))
  if (process.env.CODEVA_CODIC_PUBLIC_RELEASE === 'true' && windowsRollout().state === 'paused') {
    catalog.windows.rollout = windowsRollout()
  }
  return catalog
}

// Keep the updater endpoint Windows-specific; electron-updater uses its own
// checksum-backed latest.yml manifest and Authenticode publisher validation.
export async function codicWindowsArtifact() {
  return codicPlatformArtifact('windows')
}
