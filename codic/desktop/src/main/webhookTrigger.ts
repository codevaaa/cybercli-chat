import { createHmac } from 'node:crypto'
import { isLocalWebhookUrl, webhookCanonicalPayload, type WebhookPayload } from '../shared/scheduleTriggers.js'

export interface WebhookConfig { url: string; secretEnv: string }
export interface WebhookDeliveryResult { signed: boolean; delivered: boolean; reason: string }

/** HMAC-SHA256 of the canonical payload. Deterministic, so a receiver can verify the same signature. */
export function signWebhookPayload(secret: string, payload: WebhookPayload): string {
  return createHmac('sha256', secret).update(webhookCanonicalPayload(payload)).digest('hex')
}

/**
 * Seamed delivery for the local signed-webhook trigger. The signature is produced here, but this build
 * does not perform the network POST (recorded as a deferred runtime in the final report). Swap the body
 * to deliver for real once a local receiver exists.
 */
export function deliverSignedWebhook(config: WebhookConfig, payload: WebhookPayload, env: NodeJS.ProcessEnv = process.env): WebhookDeliveryResult {
  if (!config.url || !isLocalWebhookUrl(config.url)) return { signed: false, delivered: false, reason: 'not-a-local-url' }
  const secret = config.secretEnv ? env[config.secretEnv] : undefined
  if (!secret) return { signed: false, delivered: false, reason: 'missing-secret' }
  signWebhookPayload(secret, payload) // computed now; network delivery is seamed out in this build
  return { signed: true, delivered: false, reason: 'seamed' }
}
