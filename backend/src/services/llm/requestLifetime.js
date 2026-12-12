// Cancel provider work on disconnect, even if an auth or quota lookup took
// longer than the client was willing to wait.
export function requestLifetime(res, timeoutMs = 90_000) {
  const abort = new AbortController()
  const onClose = () => abort.abort()
  if (res.destroyed || res.writableEnded) onClose()
  else res.once('close', onClose)
  return {
    signal: AbortSignal.any([abort.signal, AbortSignal.timeout(timeoutMs)]),
    dispose() {
      res.removeListener('close', onClose)
      abort.abort()
    },
  }
}
