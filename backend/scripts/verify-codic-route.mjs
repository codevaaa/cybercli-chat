// Run with node --env-file=<private-file> scripts/verify-codic-route.mjs
import { browserProviders } from '../src/services/llm/browserProviders.js'
import { startProviderCanaries, canaryReports } from '../src/services/llm/providerCanary.js'
import { getProviderClient, resolveModelForPlan } from '../src/services/llm/gateway.js'
import { setTimeout as wait } from 'node:timers/promises'

const routes = browserProviders({ forCanary: true })
const requested = process.env.LLM_TOOL_CANARY_ROUTES?.trim()
const target = routes.find(r => r.id === requested && r.configured && r.automatic)
if (!target) {
  console.error('Specify one configured free Auto route in LLM_TOOL_CANARY_ROUTES.')
  process.exitCode = 1
} else {
  const stop = startProviderCanaries([target], getProviderClient)
  try {
    for (let i = 0; i < 450 && !canaryReports().length; i++) await wait(100)
    const textAuto = resolveModelForPlan('auto', 'free') === target.id
    const toolAuto = resolveModelForPlan('auto', 'free', '', { requireTools: true }) === target.id
    const outcome = canaryReports()[0]?.outcome || 'timeout'
    console.log({ route: target.id, outcome, textAuto, toolAuto })
    if (outcome !== 'ok' || !textAuto || !toolAuto) process.exitCode = 1
  } finally {
    stop?.()
  }
}
