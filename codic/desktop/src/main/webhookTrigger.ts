import { createHmac } from 'node:crypto'
import { isSecretEnvName, isLocalWebhookUrl, webhookCanonicalPayload, type WebhookPayload } from '../shared/scheduleTriggers.js'

export interface WebhookConfig { url: string; secretEnv: string }
export interface WebhookDeliveryResult { signed: boolean; delivered: boolean; reason: string }

/** HMAC-SHA256 of the canonical payload. Deterministic, so a receiver can verify the same signature. */
export function signWebhookPayload(secret: string, payload: WebhookPayload): string {
  return createHmac('sha256', secret).update(webhookCanonicalPayload(payload)).digest('hex')
}

/** Deliver only to an explicitly configured local receiver. */
export async function deliverSignedWebhook(config: WebhookConfig, payload: WebhookPayload, env: NodeJS.ProcessEnv = process.env): Promise<WebhookDeliveryResult> {
  if (!config.url || !isLocalWebhookUrl(config.url)) return { signed: false, delivered: false, reason: 'not-a-local-url' }
  const secret = isSecretEnvName(config.secretEnv) && Object.hasOwn(env,config.secretEnv) ? env[config.secretEnv] : undefined
  if (!secret) return { signed: false, delivered: false, reason: 'missing-secret' }
  const signature = signWebhookPayload(secret, payload)
  try {
    const result = await fetch(config.url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json', 'X-Codic-Signature': 'sha256=' + signature },
      body: JSON.stringify(payload),
    })
    await result.body?.cancel()
    return {signed:true, delivered:result.ok, reason:'HTTP ' + result.status}
  } catch { return {signed:true, delivered:false, reason:'Receiver unavailable'} }
}
