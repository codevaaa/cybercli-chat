import type { CodicWebsitePage, CodicAccountSummary, CodicDownloadCatalog, CodicDownloadItem, CodicUpdateCheck } from '../../../shared/contracts'
export const compactNumber = (n: number): string => {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(n))
}
export const planLabel = (plan: string | undefined): string => (plan ? `${plan.charAt(0).toUpperCase()}${plan.slice(1)}` : 'Free')
export interface AccountChipData { name: string; initials: string; plan: string; credits: string; creditsRemaining: number | null; signedIn: boolean }
export function accountChip(summary: CodicAccountSummary | null, signedIn: boolean): AccountChipData {
  if (!signedIn) return { name: 'Not signed in', initials: '?', plan: '', credits: '', creditsRemaining: null, signedIn: false }
  const email = summary?.user.email
  const name = email ? email.split('@')[0] : 'Codic account'
  const credits = summary?.limits.credits
  const remaining = credits ? credits.remaining : null
  return {
    name,
    initials: name.slice(0, 2).toUpperCase(),
    plan: `Codic ${planLabel(summary?.user.plan)}`,
    credits: !summary ? 'Credits unavailable' : credits && remaining !== null ? `Credits: ${compactNumber(remaining)}` : 'Credits: unlimited',
    creditsRemaining: remaining,
    signedIn: true,
  }
}
/** Account menu entries. Same order for every build; the signed-out variant only offers sign-in, settings and help. */
export interface AccountMenuEntry { id: string; label: string; hint?: string; danger?: boolean }
export function accountMenuEntries(signedIn: boolean): AccountMenuEntry[] {
  if (!signedIn) return [{ id: 'signIn', label: 'Sign in to Codic' }, { id: 'settings', label: 'Settings' }, { id: 'help', label: 'Help' }]
  return [
    { id: 'usage', label: 'Usage' },
    { id: 'buyCredits', label: 'Buy credits' },
    { id: 'pullRequests', label: 'Pull requests' },
    { id: 'downloads', label: 'Downloads' },
    { id: 'joinCommunity', label: 'Join community' },
    { id: 'settings', label: 'Settings' },
    { id: 'help', label: 'Help' },
    { id: 'logOut', label: 'Log out', danger: true },
  ]
}
/** The install/download row shown at the top of the account menu while an app update is pending. Null when there is nothing to do. */
export interface UpdateAffordance { label: string; action: 'install' | 'download' | 'busy' | 'manual' }
export function updateAffordance(update: CodicUpdateCheck | null): UpdateAffordance | null {
  if (!update) return null
  switch (update.phase) {
    case 'manual': return { label: 'Get Codic ' + update.latestVersion + ' from the website', action: 'manual' }
    case 'downloaded': return { label: 'Restart to update Codic', action: 'install' }
    case 'downloading': return { label: `Downloading update\u2026 ${Math.round(update.percent ?? 0)}%`, action: 'busy' }
    case 'available': return { label: `Update to ${update.latestVersion ?? 'the latest version'}`, action: 'download' }
    default: return null
  }
}
export const HELP_ENTRIES: ReadonlyArray<{ id: string; label: string; page?: CodicWebsitePage }> = [
  { id: 'shortcuts', label: 'Keyboard shortcuts' },
  { id: 'releaseNotes', label: 'Release notes', page: '/codic' },
  { id: 'privacy', label: 'Privacy policy', page: '/privacy-policy' },
  { id: 'terms', label: 'Terms of service', page: '/terms-of-service' },
  { id: 'status', label: 'Service status', page: '/status' },
  { id: 'feedback', label: 'Report a problem', page: '/contact' },
]
export const platformKey = (p: string): 'windows' | 'macos' | 'linux' => (p === 'darwin' ? 'macos' : p === 'win32' ? 'windows' : 'linux')
export function downloadRows(catalog: CodicDownloadCatalog, currentPlatform: string): Array<CodicDownloadItem & { current: boolean; sizeLabel: string }> {
  const order = ['windows', 'macos', 'linux']
  const key = platformKey(currentPlatform)
  return Object.entries(catalog)
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
    .map(([platform, item]) => ({ ...item, platform, current: platform === key, sizeLabel: item.size ? `${(item.size / 1048576).toFixed(1)} MB` : '' }))
}
