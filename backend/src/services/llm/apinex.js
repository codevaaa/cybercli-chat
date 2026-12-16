// Exact service IDs confirmed by APINEX GET /v1/models. Credentials stay in
// the backend key pool; this catalog contains no account or credential data.
export const APINEX_BASE_URL = 'https://api.apinex.bond/v1'
export const APINEX_MODELS = Object.freeze([
  'free/gpt-6-luna', 'free/glm-5.3-flash', 'free/deepseek-v4-pro-0813',
  'free/minimax-m3.1-flash', 'free/qwen-3.8-max', 'free/deepseek-v4.1-flash',
])
export const apinexId = model => `apinex/${model}`
// Conservatively reserve unverified service entitlements for higher plans.
export const APINEX_SUBSCRIPTION_MODELS = new Set(APINEX_MODELS.slice(3))
