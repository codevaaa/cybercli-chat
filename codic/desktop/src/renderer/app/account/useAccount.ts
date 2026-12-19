import { useCallback, useEffect, useState } from 'react'
import type { CodicAccountSummary } from '../../../shared/contracts'
/** Loads the account summary (plan and credits) once and on demand. */
export function useAccount(signedIn: boolean): { summary: CodicAccountSummary | null; error: string; refresh(): void } {
  const [summary, setSummary] = useState<CodicAccountSummary | null>(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!signedIn || !window.codic?.account) { setSummary(null); setError(''); return }
    let active = true
    window.codic.account.getSummary()
      .then((s) => { if (active) { setSummary(s); setError('') } })
      .catch((e) => { if (active) { setSummary(null); setError(e instanceof Error ? e.message : 'Account details are unavailable.') } })
    return () => { active = false }
  }, [signedIn, tick])
  const refresh = useCallback(() => setTick((t) => t + 1), [])
  return { summary, error, refresh }
}
