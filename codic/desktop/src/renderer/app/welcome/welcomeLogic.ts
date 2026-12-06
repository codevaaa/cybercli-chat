export const LEGAL_VERSION = '2026-06'
export const WELCOME_STEPS = ['legal', 'agents', 'projects', 'ready'] as const
export type WelcomeStep = (typeof WELCOME_STEPS)[number]
export const nextStep = (s: WelcomeStep): WelcomeStep => WELCOME_STEPS[Math.min(WELCOME_STEPS.length - 1, WELCOME_STEPS.indexOf(s) + 1)]
export const prevStep = (s: WelcomeStep): WelcomeStep => WELCOME_STEPS[Math.max(0, WELCOME_STEPS.indexOf(s) - 1)]
/** The welcome flow shows until the terms of the current version are accepted and the flow finished once. */
export function needsWelcome(settings: { 'legal-accepted-version'?: unknown; 'welcome-completed'?: unknown }): boolean {
  return settings['welcome-completed'] !== true || settings['legal-accepted-version'] !== LEGAL_VERSION
}
export type GatewayState = { state: 'checking' } | { state: 'ready'; models: number } | { state: 'signed-out' } | { state: 'unavailable'; message: string }
export function gatewayState(result: { models?: unknown[] } | null, error: string | null): GatewayState {
  if (error) return /sign|auth|token|401/i.test(error) ? { state: 'signed-out' } : { state: 'unavailable', message: error }
  return result ? { state: 'ready', models: Array.isArray(result.models) ? result.models.length : 0 } : { state: 'checking' }
}
export const toggleSelected = (selected: string[], path: string): string[] => (selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path])
