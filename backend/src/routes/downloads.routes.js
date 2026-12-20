import { Router } from 'express'
import { r2FileExists, getR2PublicUrl, isR2Available } from '../services/downloads/r2Service.js'
import { editorArtifact, editorCatalog } from '../services/downloads/editorRelease.js'
import { windowsRollout, codicPlatformArtifact, codicReleaseCatalog, codicWindowsArtifact } from '../services/downloads/codicRelease.js'

const router = Router()

const GITHUB_REPO = 'https://github.com/codevaaa/cybercli-chat/releases'

// Resolve the release server-side. Give the client a short-lived asset URL
// without a repository path. Keep range requests and large transfers on the CDN.
async function releaseDownload(res, url) {
  res.set('Cache-Control','no-store')
  res.set('Referrer-Policy','no-referrer')
  try {
    const head = await fetch(url, { method:'HEAD', redirect:'manual', signal:AbortSignal.timeout(12000) })
    if (head.status === 404) return res.status(404).json({error:'Installer not found.'})
    if ([301,302,303,307,308].includes(head.status)) {
      const asset = new URL(head.headers.get('location'))
      if (asset.origin === 'https://release-assets.githubusercontent.com' && !asset.username &&
          !asset.password && asset.pathname.startsWith('/github-production-release-asset/')) {
        return res.status(302).set('Location',asset.href).end()
      }
    }
  } catch { /* Never echo the upstream URL or query string. */ }
  return res.status(503).json({error:'Installer temporarily unavailable. Try again shortly.'})
}

router.get('/preview/codic/:version/:filename',(req,res) => {
  const {version,filename} = req.params
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) || ![
    'Codic-Setup-'+version+'.exe','Codic-'+version+'-arm64.dmg',
    'Codic-'+version+'-x64.dmg','Codic-'+version+'.AppImage','codic-desktop_'+version+'_amd64.deb',
  ].includes(filename)) return res.status(404).end()
  if (filename.endsWith('.exe') && windowsRollout().state === 'paused') return res.status(404).end()
  return releaseDownload(res, GITHUB_REPO+'/download/codic-preview-'+version+'/'+filename)
})

// Download allowlist for the main desktop app.
const FILE_MAP = {
  // Desktop app — actual asset names in the v0.5.6 release
  'Codeva-win-x64.exe': { file: 'Codeva-win-x64.exe', tag: 'latest' },
  'Codeva-mac-universal.dmg': { file: 'Codeva-mac-universal.dmg', tag: 'latest' },
  'Codeva-linux-x64.AppImage': { file: 'Codeva-linux-x86_64.AppImage', tag: 'latest' },
  'Codeva-linux-x64.deb': { file: 'Codeva-linux-amd64.deb', tag: 'latest' },
}

const DOWNLOAD_META = {
  'Codeva-win-x64.exe': { platform: 'windows', name: 'Codeva for Windows', size: '~78 MB', arch: 'x64' },
  'Codeva-mac-universal.dmg': { platform: 'macos', name: 'Codeva for Mac', size: '~80 MB', arch: 'universal' },
  'Codeva-linux-x64.AppImage': { platform: 'linux', name: 'Codeva for Linux (AppImage)', size: '~75 MB', arch: 'x64' },
  'Codeva-linux-x64.deb': { platform: 'linux', name: 'Codeva for Linux (.deb)', size: '~70 MB', arch: 'amd64' },
}

function codicWindowsReleaseDate() {
  const configured = process.env.CODEVA_CODIC_WINDOWS_RELEASE_DATE
  const date = configured ? new Date(configured) : new Date()
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString()
}

// Editor installers are distinct from the existing chat desktop releases.
// Only complete artifacts in the release manifest are downloadable, logged out.
router.get('/editor', async (_req, res, next) => {
  try { res.setHeader('Cache-Control', 'no-store'); res.json({ downloads: await editorCatalog() }) } catch (error) { next(error) }
})
router.get('/editor/:filename', async (req, res, next) => {
  try {
    const artifact = await editorArtifact(req.params.filename)
    if (!artifact) return res.status(404).json({ error: 'Codeva editor installer has not been published for this platform' })
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Checksum-SHA256', artifact.sha256)
    if (artifact.remoteUrl) return res.redirect(302, artifact.remoteUrl)
    res.download(artifact.file, artifact.filename, error => { if (error) next(error) })
  } catch (error) { next(error) }
})

// Codic installers are opt-in and only advertised after their configured
// SHA-256 metadata and reachable safe HTTPS artifacts are configured per platform.
router.use('/codic', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
router.get('/codic', async (_req, res, next) => {
  try {
    res.json(await codicReleaseCatalog())
  } catch (error) { next(error) }
})
router.get('/codic/:platform', async (req, res, next) => {
  try {
    const platform = req.params.platform
    const release = await codicPlatformArtifact(platform)
    if (!release) return res.status(404).json({ error: 'The Codic ' + platform + ' installer has not been published.' })
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Checksum-SHA256', release.sha256)
    return res.redirect(302, release.url)
  } catch (error) { return next(error) }
})

// Generic electron-updater metadata. The manifest only advertises an installer
// when the same HTTPS release has an electron-builder SHA-512 checksum.
router.get('/codic/updates/latest.yml', async (_req, res, next) => {
  try {
    const release = await codicWindowsArtifact()
    if (!release?.sha512) return res.status(404).type('text/plain').send('Codic update feed is not configured.')
    const quote = value => `'${String(value).replace(/'/g, "''")}'`
    const manifest = [
      `version: ${release.version}`,
      ...(release.rollout.state === 'staged' ? ['stagingPercentage: ' + release.rollout.percentage] : []),
      'files:',
      `  - url: ${quote(release.filename)}`,
      `    sha512: ${quote(release.sha512)}`,
      ...(release.size ? [`    size: ${release.size}`] : []),
      `path: ${quote(release.filename)}`,
      `sha512: ${quote(release.sha512)}`,
      `releaseDate: ${quote(codicWindowsReleaseDate())}`,
      '',
    ].join('\n')
    res.type('text/yaml').send(manifest)
  } catch (error) { next(error) }
})
router.get('/codic/updates/:filename', async (req, res, next) => {
  try {
    const release = await codicWindowsArtifact()
    if (!release?.sha512 || req.params.filename !== release.filename) return res.status(404).json({ error: 'The Codic update artifact was not found.' })
    res.setHeader('X-Content-Type-Options', 'nosniff')
    return res.redirect(302, release.url)
  } catch (error) { return next(error) }
})

/**
 * Primary: R2 CDN redirect (fast, zero egress cost)
 * Fallback: GitHub proxy (streams through our server)
 */
router.get('/:filename', async (req, res, next) => {
  try {
    const { filename } = req.params
    const entry = Object.hasOwn(FILE_MAP,filename) && FILE_MAP[filename]

    if (!entry) {
      return res.status(404).json({ error: 'File not found' })
    }
    const githubFilename = entry.file

    // --- Try R2 CDN first (fastest, cheapest) ---
    if (isR2Available()) {
      const exists = await r2FileExists(githubFilename)
      if (exists) {
        const cdnUrl = getR2PublicUrl(githubFilename)
        console.log(`[Download] R2 redirect: ${filename} → ${cdnUrl}`)
        return res.redirect(302, cdnUrl)
      }
    }

    // --- GitHub: build URL from the correct release tag ---
    const githubUrl = entry.tag === 'latest'
      ? `${GITHUB_REPO}/latest/download/${githubFilename}`
      : `${GITHUB_REPO}/download/${entry.tag}/${githubFilename}`

    return releaseDownload(res, githubUrl)
  } catch (error) {
    next(error)
  }
})

/**
 * GET /api/v1/downloads
 * Returns available downloads with current source info
 */
router.get('/', (req, res) => {
  const r2Enabled = isR2Available()
  const downloads = Object.entries(DOWNLOAD_META).map(([filename, meta]) => ({
    ...meta,
    filename,
    url: `/api/v1/downloads/${filename}`,
    source: r2Enabled ? 'r2-cdn' : 'github-proxy',
  }))

  res.json({
    source: r2Enabled ? 'r2-cdn' : 'github-proxy',
    downloads,
  })
})

/**
 * GET /api/v1/downloads/extension/version
 * Returns the latest extension version and update download URL.
 */
router.get('/extension/version', (req, res) => {
  res.json({
    version: '0.2.0',
    minCompatibleVersion: '0.1.0',
    downloadUrl: 'https://github.com/codevaaa/cybercoder/archive/refs/heads/master.zip'
  })
})

export default router
