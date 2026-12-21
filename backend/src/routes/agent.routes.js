import { resolveAgentModel as resolveModel } from '../services/llm/codevaRoutes.js'
import { publicModels, autoMode, publicId, modelProblem } from '../services/llm/publicModels.js'
import { Router } from 'express'
import { authenticateCLI, requireAuth } from '../middleware/auth.js'
import { llmGateway } from '../services/llm/gateway.js'
import { PLANS } from '../config/plans.js'

const router = Router()
const authenticateAgent = (req, res, next) => {
  const middleware = req.headers['x-cli-session'] ? authenticateCLI : requireAuth
  Promise.resolve(middleware(req, res, next)).catch(next)
}

/**
 * POST /api/v1/agent/complete
 *
 * Agentic completion endpoint for the VS Code extension and CLI. Supports
 * OpenAI-compatible tool-calling format so the extension can use Codeva models
 * (Ravan, Madhav, etc.) with full agentic capabilities. The gateway resolves
 * the model by plan and routes to the best available provider.
 *
 * Prefer /api/v1/ide/complete for the Codevaa IDE tunnel (same contract).
 *
 * Accepts: { messages, model, temperature, tools?, tool_choice?, stream }
 * Returns: OpenAI-compatible response with tool_calls if the model wants tools.
 *
 * Auth: either CLI session (x-cli-session) or JWT Bearer token.
 */
router.post('/complete', authenticateAgent, async (req, res, next) => {
  try {
    const plan = req.user?.plan || 'free'

    const { messages, model, temperature = 0.4, tools, tool_choice, stream = false, system, max_tokens } = req.body || {}
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2 ||
        typeof stream !== 'boolean' || (system != null && typeof system !== 'string') ||
        (max_tokens != null && (!Number.isSafeInteger(max_tokens) || max_tokens < 1 || max_tokens > 32768)) ||
        (tools != null && (!Array.isArray(tools) || tools.length > 128))) {
      return res.status(400).json({ error:'Invalid generation options.' })
    }
    if (!Array.isArray(messages) || !messages.length || messages.some(m => !m || !['system', 'user', 'assistant', 'tool'].includes(m.role)) || (model != null && typeof model !== 'string')) {
      return res.status(400).json({ error: 'messages array is required' })
    }

    const problem = modelProblem(model, plan)
    if (problem) return res.status(problem.status).json({error: problem.error})
    const resolvedModel = resolveModel(publicId(model))

    // Inject system message if provided (skip identity overwrite of custom system)
    const agentMessages = messages.map(message => message.role === 'system' ? { ...message, _skip_inject: true } : message)
    const fullMessages = system
      ? [{ role: 'system', content: system, _skip_inject: true }, ...agentMessages]
      : agentMessages

    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(120000)])
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')

      try {
        const generator = llmGateway.complete({
          messages: fullMessages,
          model: resolvedModel,
          temperature,
          plan,
          tools,
          tool_choice,
          max_tokens, signal,
        })
        for await (const chunk of generator) {
          if (signal.aborted || res.destroyed) break
          // Convert gateway format to OpenAI-compatible SSE
          if (chunk.type === 'token') {
            res.write(`data: ${JSON.stringify({
              choices: [{ delta: { content: chunk.content }, index: 0 }]
            })}\n\n`)
          } else if (chunk.type === 'tool_calls_delta') {
            res.write(`data: ${JSON.stringify({
              choices: [{ delta: { tool_calls: chunk.tool_calls }, index: 0 }]
            })}\n\n`)
          } else if (chunk.type === 'finish') {
            res.write(`data: ${JSON.stringify({
              choices: [{ delta: {}, finish_reason: chunk.finish_reason, index: 0 }]
            })}\n\n`)
          } else if (chunk.type === 'done') {
            break
          } else if (chunk.type === 'error') {
            res.write(`data: ${JSON.stringify({ error: 'Completion unavailable.' })}\n\n`)
          }
        }
        if (!res.writableEnded) res.write('data: [DONE]\n\n')
      } catch (err) {
        res.write(`data: ${JSON.stringify({ error: 'Completion unavailable.' })}\n\n`)
      }
      res.end()
    } else {
      // Non-streaming: return full response (for tool-calling round-trips)
      try {
        const result = await llmGateway.completeNonStream({
          messages: fullMessages,
          model: resolvedModel,
          temperature,
          plan,
          tools,
          tool_choice,
          max_tokens, signal,
        })
        if (result.error) {
          return res.status(502).json({ error: 'Provider unavailable' })
        }
        const message = {
          role: 'assistant',
          content: result.content ?? (result.tool_calls ? null : ''),
        }
        if (result.tool_calls?.length) message.tool_calls = result.tool_calls
        // Return in OpenAI-compatible format
        res.json({
          choices: [{
            message,
            finish_reason: result.finish_reason || (result.tool_calls ? 'tool_calls' : 'stop'),
            index: 0,
          }],
          model: publicId(model),
          usage: {
            prompt_tokens: result.tokens_in || 0,
            completion_tokens: result.tokens_out || 0,
            total_tokens: (result.tokens_in || 0) + (result.tokens_out || 0),
          },
        })
      } catch (err) {
        res.status(500).json({ error: 'Completion unavailable.' })
      }
    }
  } catch (err) {
    if (err.status === 401 || err.message?.includes('Unauthorized')) {
      return res.status(401).json({ error: 'Authentication failed' })
    }
    next(err)
  }
})

/**
 * GET /api/v1/agent/models
 * Returns available models for the user's plan with Codeva names.
 */
router.get('/models', authenticateAgent, async (req, res) => {
  const plan = req.user?.plan || 'free'
  const planConfig = PLANS[plan] || PLANS.free

  const models = [autoMode, ...publicModels]

  // Filter by plan's allowed tiers, but return all models.
  // Mark models as 'locked: true' if the user doesn't have the tier.
  const allowed = new Set(planConfig.allowedTiers || ['fast', 'balanced'])
  const available = models.map(m => ({
    ...m,
    locked: m.id !== 'auto' && !allowed.has(m.tier)
  }))

  res.json({ models: available, plan, requestsPerHour: planConfig.requestsPerHour })
})

/**
 * POST /api/v1/agent/sub-agents
 * Spawn multiple sub-agent tasks in parallel (like spawn_team in the CLI).
 * Each task gets its own completion call; results are returned together.
 */
router.post('/sub-agents', authenticateAgent, async (req, res, next) => {
  try {
    const plan = req.user?.plan || 'free'
    const planConfig = PLANS[plan] || PLANS.free
    const { tasks } = req.body || {}

    if (!Array.isArray(tasks) || tasks.length === 0 || tasks.some(t => !t || typeof t.prompt !== 'string' || !t.prompt.trim() || t.prompt.length > 120000 ||
        (t.system != null && typeof t.system !== 'string') ||
        (t.temperature != null && (!Number.isFinite(t.temperature) || t.temperature < 0 || t.temperature > 2)))) {
      return res.status(400).json({ error: 'tasks array is required' })
    }

    // Limit concurrency by plan
    const maxParallel = planConfig.maxParallelAgents || 1
    if (tasks.length > maxParallel) return res.status(400).json({ error: `Your plan allows at most ${maxParallel} parallel tasks`, maxParallel })
    const problem = tasks.map(task => modelProblem(task.model, plan)).find(Boolean)
    if (problem) return res.status(problem.status).json({error: problem.error})
    const limited = tasks

    const results = await Promise.allSettled(
      limited.map(async (task) => {
        const result = await llmGateway.completeNonStream({
          messages: [
            { role: 'system', content: task.system || 'You are a focused sub-agent. Complete the assigned task concisely.', _skip_inject: true },
            { role: 'user', content: task.prompt },
          ],
          model: resolveModel(publicId(task.model)),
          temperature: task.temperature ?? 0.4,
          signal: AbortSignal.timeout(120000),
          plan,
        })
        if (result.error) throw new Error(result.error)
        return { task: task.name || task.prompt.slice(0, 50), content: result.content || result.text || '' }
      })
    )

    const output = results.map((r, i) => ({
      task: limited[i].name || limited[i].prompt.slice(0, 50),
      status: r.status === 'fulfilled' ? 'done' : 'failed',
      content: r.status === 'fulfilled' ? r.value.content : 'Completion unavailable.',
    }))

    res.json({ results: output, plan, maxParallel })
  } catch (err) {
    next(err)
  }
})

export default router
