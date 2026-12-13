// An HTML interstitial is not an account decision from the JSON API.
export function isHtmlResponse(contentType) {
  return /^text\/html(?:\s*;|$)/i.test(String(contentType || '').trim())
}

export function requireApiResponse(response) {
  if (!isHtmlResponse(response.headers?.get('content-type'))) return
  throw Object.assign(new Error('The service returned a web page instead of verifying your account. Retry in a moment. If this continues, contact support.'), {
    status: 503,
    code: 'API_HTML_RESPONSE',
  })
}
