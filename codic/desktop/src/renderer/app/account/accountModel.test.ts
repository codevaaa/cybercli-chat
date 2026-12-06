import { describe, expect, it } from 'vitest'
import type { CodicUpdateCheck } from '../../../shared/contracts'
import { accountChip, accountMenuEntries, compactNumber, downloadRows, planLabel, platformKey, updateAffordance } from './accountModel'
const summary = { user: { id: '1', email: 'sam@x.dev', plan: 'pro', viaApiKey: false }, limits: { requestsPerHour: 100, credits: { label: 'Credits', total: 2_000_000, used: 500_000, remaining: 1_500_000 } } }
const update = (phase: CodicUpdateCheck['phase'], percent: number | null = null): CodicUpdateCheck => ({ currentVersion: '1.0.0', latestVersion: '1.1.0', available: phase === 'available' || phase === 'downloaded', downloadPath: null, message: '', phase, percent, transferredBytes: null, totalBytes: null, bytesPerSecond: null })
describe('accountModel', () => {
  it('formats numbers and plans', () => {
    expect(compactNumber(1_500_000)).toBe('1.5M')
    expect(compactNumber(46)).toBe('46')
    expect(compactNumber(2000)).toBe('2K')
    expect(planLabel('pro')).toBe('Pro')
    expect(planLabel(undefined)).toBe('Free')
  })
  it('builds the chip for signed in, unlimited and signed out states', () => {
    expect(accountChip(summary, true)).toMatchObject({ name: 'sam', initials: 'SA', plan: 'Codic Pro', credits: 'Credits: 1.5M' })
    expect(accountChip({ ...summary, limits: { requestsPerHour: null } }, true).credits).toBe('Credits: unlimited')
    expect(accountChip(null, true).credits).toBe('Credits unavailable')
    expect(accountChip(null, false).signedIn).toBe(false)
  })
  it('offers a signed-out menu without account items', () => {
    expect(accountMenuEntries(false).map((e) => e.id)).toEqual(['signIn', 'settings', 'help'])
    expect(accountMenuEntries(true).map((e) => e.id)).toEqual(['usage', 'buyCredits', 'pullRequests', 'downloads', 'joinCommunity', 'settings', 'help', 'logOut'])
  })
  it('surfaces an update affordance only when there is an update to act on', () => {
    expect(updateAffordance(null)).toBeNull()
    expect(updateAffordance(update('idle'))).toBeNull()
    expect(updateAffordance(update('not-available'))).toBeNull()
    expect(updateAffordance(update('available'))).toMatchObject({ action: 'download' })
    expect(updateAffordance(update('downloaded'))).toMatchObject({ action: 'install' })
    expect(updateAffordance(update('downloading', 42))?.action).toBe('busy')
    expect(updateAffordance(update('downloading', 42))?.label).toContain('42%')
  })
  it('orders downloads and flags the current platform', () => {
    const rows = downloadRows({ linux: { platform: 'linux', available: false }, windows: { platform: 'windows', available: true, size: 2097152 } }, 'win32')
    expect(rows.map((r) => r.platform)).toEqual(['windows', 'linux'])
    expect(rows[0]).toMatchObject({ current: true, sizeLabel: '2.0 MB' })
    expect(platformKey('darwin')).toBe('macos')
  })
})
