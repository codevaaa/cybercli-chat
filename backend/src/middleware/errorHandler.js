export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err)
  // Parse and validation exceptions can include submitted text or credentials.
  // Log the request identifier for correlation, never raw exception data.
  const status = err.statusCode || err.status
  const statusCode = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500
  if (statusCode >= 500) console.error(`[ERROR] ${req.method} ${req.id || 'unassigned'} ${statusCode}`)

  if (err.name === 'ZodError') {
    return res.status(400).json({
      error: 'Validation error',
      details: (err.issues || []).map(e => ({ path: e.path.join('.'), code: e.code })),
    })
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({
      error: 'Validation error',
      fields: Object.keys(err.errors || {}),
    })
  }

  if (err.code === '23505' || err.code === 11000) {
    return res.status(409).json({ error: 'Resource already exists' })
  }

  const message = {
    400: 'Invalid request.', 401: 'Sign in required.', 403: 'Access denied.',
    404: 'Not found.', 413: 'Request too large.', 429: 'Too many requests.',
    503: 'Service unavailable.',
  }[statusCode] || (statusCode < 500 ? 'Request rejected.' : 'Internal server error')
  res.status(statusCode).json({ error: message })
}
