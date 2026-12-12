import { Router } from 'express'
import { randomUUID as uuidv4 } from 'node:crypto'
import CLISession from '../models/CLISession.js'
import KnowledgeGraph from '../models/KnowledgeGraph.js'
import UsageAnalytics from '../models/UsageAnalytics.js'
import { serveTurn, codicTurnLimiter } from '../services/coder/chatTurn.js'
import { getCoderCatalog, checkQuota, estimateTokens } from '../services/coder/turnCore.js'
import { activeApiKey, authenticateCLI, isUserBanned } from '../middleware/auth.js'
import supabase from '../config/supabase.js'
import { getPlan } from '../config/plans.js'

const router = Router()

// CLI Authentication - Exchange API key for session token
router.post('/auth', async (req, res, next) => {
  try {
    const { api_key, machine_id, machine_name, os, shell, cwd } = req.body || {}

    if (typeof api_key !== 'string' || !api_key || api_key.length > 1024 ||
        typeof machine_id !== 'string' || !machine_id || machine_id.length > 256 ||
        [machine_name, os, shell, cwd].some(value => value != null && (typeof value !== 'string' || value.length > 4096))) {
      return res.status(400).json({ error: 'API key and machine ID are required' })
    }

    // Validate API key
    const apiKeyDoc = await activeApiKey(api_key)
    if (!apiKeyDoc) {
      return res.status(401).json({ error: 'Invalid or revoked API key' })
    }

    if (await isUserBanned(apiKeyDoc.user_id)) return res.status(403).json({ error: 'Account suspended' })

    // Update API key usage
    apiKeyDoc.last_used_at = new Date()
    apiKeyDoc.usage_count = (apiKeyDoc.usage_count || 0) + 1
    await apiKeyDoc.save()

    // Create new CLI session
    let normalizedOs = 'linux'
    if (os) {
      const lowerOs = os.toLowerCase()
      if (lowerOs.includes('win')) normalizedOs = 'windows'
      else if (lowerOs.includes('darwin') || lowerOs.includes('mac')) normalizedOs = 'macos'
    }

    const sessionId = `sess_${uuidv4().replace(/-/g, '')}`
    const session = new CLISession({
      session_id: sessionId,
      user_id: apiKeyDoc.user_id,
      api_key_id: apiKeyDoc._id,
      machine_id,
      machine_name: machine_name || `Machine-${machine_id.slice(0, 8)}`,
      os: normalizedOs,
      shell: shell || 'unknown',
      working_directory: cwd || '/',
      ip_address: req.ip,
      user_agent: req.headers['user-agent'],
      status: 'active'
    })

    await session.save()

    // Get user info from Supabase
    const { data: user } = supabase ? await supabase
      .from('users')
      .select('id, email, name, plan')
      .eq('id', apiKeyDoc.user_id)
      .single() : { data: null }

    // Get or create usage analytics
    const analytics = await UsageAnalytics.getOrCreate(apiKeyDoc.user_id, user?.plan)

    res.json({
      success: true,
      session_id: sessionId,
      user: {
        id: user?.id || apiKeyDoc.user_id,
        email: user?.email,
        name: user?.name,
        plan: user?.plan || 'free'
      },
      quota: analytics.quota,
      expires_at: session.expires_at
    })
  } catch (error) {
    next(error)
  }
})

// Refresh session
router.post('/auth/refresh', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    
    session.last_activity_at = new Date()
    session.expires_at = new Date(Date.now() + 24 * 60 * 60 * 1000)
    await session.save()

    // Get fresh quota info
    const analytics = await UsageAnalytics.getOrCreate(session.user_id)

    res.json({
      success: true,
      session_id: session.session_id,
      quota: analytics.quota,
      expires_at: session.expires_at
    })
  } catch (error) {
    next(error)
  }
})

// End session
router.post('/auth/logout', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    
    await session.endSession()

    res.json({ success: true, message: 'Session ended successfully' })
  } catch (error) {
    next(error)
  }
})

// Get user context for AI prompts
router.get('/context', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    const { prompt } = req.query

    // Get knowledge graph
    let knowledgeGraph = await KnowledgeGraph.findOne({ user_id: session.user_id })
    
    if (!knowledgeGraph) {
      // Create empty knowledge graph
      knowledgeGraph = new KnowledgeGraph({
        user_id: session.user_id,
        skills: [],
        projects: [],
        coding_patterns: { preferred_languages: [] }
      })
    }

    // Get recent session context
    const recentSessions = await CLISession.find({
      user_id: session.user_id,
      status: 'closed'
    })
    .sort({ ended_at: -1 })
    .limit(5)
    .select('ai_interactions working_directory commands')

    const context = {
      knowledge: knowledgeGraph.getContextForPrompt(prompt || ''),
      recent_sessions: recentSessions.map(s => ({
        directory: s.working_directory,
        commands: s.total_commands,
        interactions: s.ai_interactions.slice(-3)
      })),
      current_session: {
        working_directory: session.working_directory,
        total_commands: session.total_commands,
        ai_interactions_count: session.ai_interactions.length
      }
    }

    res.json(context)
  } catch (error) {
    next(error)
  }
})

// Update knowledge graph from interaction
router.post('/context/update', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    const { technologies, code_quality, patterns_detected } = req.body

    let knowledgeGraph = await KnowledgeGraph.findOne({ user_id: session.user_id })
    
    if (!knowledgeGraph) {
      knowledgeGraph = new KnowledgeGraph({
        user_id: session.user_id,
        skills: [],
        projects: [],
        coding_patterns: { preferred_languages: [] }
      })
    }

    // Update skills
    if (technologies?.length) {
      await knowledgeGraph.updateSkills(technologies, code_quality || 0.7)
    }

    // Update coding patterns
    if (patterns_detected?.length) {
      knowledgeGraph.coding_patterns = knowledgeGraph.coding_patterns || {}
      knowledgeGraph.coding_patterns.patterns_detected = [
        ...(knowledgeGraph.coding_patterns.patterns_detected || []),
        ...patterns_detected
      ]
    }

    knowledgeGraph.updated_at = new Date()
    await knowledgeGraph.save()

    res.json({ success: true, updated: true })
  } catch (error) {
    next(error)
  }
})

// Legacy CLI and VS Code use a different SSE envelope around the same
// model and tool protocol as Codic. Share validation, quotas and cancellation.
router.post('/complete', authenticateCLI, codicTurnLimiter, async (req, res, next) => {
  try {
    const { prompt, messages, model = 'auto', system, ...options } = req.body || {}
    if ((messages == null && (typeof prompt !== 'string' || !prompt.trim())) || typeof model !== 'string') {
      return res.status(400).json({ error: 'Provide a prompt or conversation and a valid model.' })
    }
    const normalized = model.toLowerCase()
    const alias = getCoderCatalog().find(item => item.id === `codeva/${normalized}`)
    req.body = { ...options, model: alias?.id || model, messages: messages ?? [{ role: 'user', content: prompt }], system }
    return await serveTurn(req, res, next, { cli: true })
  } catch (error) {
    return next(error)
  }
})

// Multi-model consensus
router.post('/consensus', authenticateCLI, codicTurnLimiter, async (req, res, next) => {
  try {
    const plan = getPlan(req.user.plan)
    if (!plan.features.council) return res.status(403).json({ error: 'Council requires a paid plan.' })
    const { prompt } = req.body || {}
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 24_000) {
      return res.status(400).json({ error: 'Provide a prompt of up to 24000 characters.' })
    }
    const messages = [{ role: 'user', content: prompt }]
    const analytics = await UsageAnalytics.getOrCreate(req.user.id, plan.id)
    const input = estimateTokens(messages)
    if (!checkQuota(analytics, input).ok) return res.status(429).json({ error: 'Quota exceeded.' })
    const { runCouncilNonStream } = await import('../services/llm/councilEngine.js')
    const start = Date.now()
    const content = await runCouncilNonStream(messages)
    if (!content) return res.status(502).json({ error: 'Consensus is temporarily unavailable.' })
    const output = Math.ceil(content.length / 4)
    await analytics.trackUsage('council', 'gateway', input, output, 0, Date.now() - start)
    return res.json({
      consensus: content,
      responses: [{ content, model: 'council' }],
      aggregated: { combinedContent: content, totalTokens: input + output, estimated: true },
    })
  } catch (error) {
    return next(error)
  }
})

// Get available models
router.get('/models', authenticateCLI, async (req, res, next) => {
  try {
    const plan = getPlan(req.user.plan)
    const models = getCoderCatalog().filter(model => model.id === 'auto' || plan.allowedTiers.includes(model.tier))

    res.json({
      models,
      plan: plan.id
    })
  } catch (error) {
    next(error)
  }
})

// Track command execution
router.post('/track/command', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    const { command, args, cwd, exit_code, output_preview, duration_ms } = req.body

    await session.addCommand(command, args, cwd, exit_code, output_preview, duration_ms)

    res.json({ success: true, tracked: true })
  } catch (error) {
    next(error)
  }
})

// Get session stats
router.get('/stats', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    const analytics = await UsageAnalytics.getOrCreate(session.user_id)

    res.json({
      current_session: {
        id: session.session_id,
        started_at: session.started_at,
        total_commands: session.total_commands,
        ai_interactions: session.ai_interactions.length,
        status: session.status
      },
      usage: {
        quota: analytics.quota,
        this_session: {
          tokens: session.ai_interactions.reduce((sum, i) => sum + (i.tokens_input + i.tokens_output), 0),
          cost: session.ai_interactions.reduce((sum, i) => sum + i.cost, 0),
          commands: session.total_commands
        },
        today: analytics.daily_usage[analytics.daily_usage.length - 1] || null,
        this_month: {
          total_requests: analytics.total_requests,
          total_cost: analytics.total_cost,
          total_commands: analytics.total_commands
        }
      }
    })
  } catch (error) {
    next(error)
  }
})

// Get usage graphs data for Web Dashboard
router.get('/usage/graphs', authenticateCLI, async (req, res, next) => {
  try {
    const { session } = req
    const analytics = await UsageAnalytics.getOrCreate(session.user_id)

    // Format daily usage for charting (last 30 days)
    const thirtyDaysAgo = new Date()
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

    const dailyData = analytics.daily_usage
      .filter(d => new Date(d.date) >= thirtyDaysAgo)
      .map(d => ({
        date: d.date.toISOString().split('T')[0],
        tokens: d.tokens_input + d.tokens_output,
        cost: d.cost,
        requests: d.requests_count
      }))

    // Format model breakdown
    const modelBreakdown = analytics.model_usage.map(m => ({
      model: m.model,
      tokens: m.total_tokens,
      cost: m.total_cost,
      percentage: analytics.total_tokens_input + analytics.total_tokens_output > 0 
        ? ((m.total_tokens / (analytics.total_tokens_input + analytics.total_tokens_output)) * 100).toFixed(1)
        : 0
    }))

    res.json({
      success: true,
      totals: {
        total_tokens: analytics.total_tokens_input + analytics.total_tokens_output,
        total_cost: analytics.total_cost,
        total_requests: analytics.total_requests
      },
      quota: {
        limit: analytics.quota.monthly_token_limit,
        used: analytics.quota.tokens_used_this_month,
        remaining: Math.max(0, analytics.quota.monthly_token_limit - analytics.quota.tokens_used_this_month),
        percentage: ((analytics.quota.tokens_used_this_month / analytics.quota.monthly_token_limit) * 100).toFixed(1)
      },
      daily_chart: dailyData,
      model_breakdown: modelBreakdown
    })
  } catch (error) {
    next(error)
  }
})

// Health check for CLI
router.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    features: {
      ai_completion: true,
      streaming: true,
      consensus: true,
      knowledge_graph: true,
      usage_tracking: true
    }
  })
})



export default router
