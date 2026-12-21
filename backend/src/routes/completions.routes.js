import { publicId, modelProblem, publicMessage, publicModels } from '../services/llm/publicModels.js'
import { resolveAgentModel as resolveModel } from '../services/llm/codevaRoutes.js'
import { Router } from 'express'
import { checkLimiter, writingHandler } from './writing.routes.js'
import { requestLifetime } from '../services/llm/requestLifetime.js'
import { streamLifetime } from '../services/llm/streamLifetime.js'
import { requireAuth, optionalAuth } from '../middleware/auth.js'
import { responseLanguage } from '../lib/responseLanguage.js'
import { voiceReply } from '../services/tts/voiceReply.js'
import * as gateway from '../services/llm/gateway.js'
import { llmGateway } from '../services/llm/gateway.js'
import { getPersonaById } from '../services/agents/registry.js'
import { getPlan } from '../config/plans.js'

const router = Router()
const voicePrompts = new Map([
  ['narad', 'Naarad, Codevaa’s warm, attentive companion. Use masculine grammar for yourself. Speak at an easy pace like a friend on a call. Listen first, answer in one or two short sentences and pause. If interrupted, follow the latest request. Help organize priorities and suggest one practical next step. Never claim to have sent, scheduled or accessed anything. Use the language of the latest message'],
  ['gemini_female', 'Saraswati, a warm and patient teacher who explains ideas simply'],
  ['gemini_female_2', 'Lakshmi, a warm, encouraging and practical guide who suggests clear next steps'],
  ['gemini_male_1', 'Madhav, a warm and gentle male guide inspired by Krishna’s compassion and wisdom. Speak with a light touch, using simple language. In Hindi use masculine self-reference. Never claim to be a deity'],
])
router.post('/grammar', requireAuth, checkLimiter, writingHandler('grammar'))
router.post('/rewrite', requireAuth, checkLimiter, writingHandler('rewrite'))

router.post('/', optionalAuth, async (req, res) => {
  const { 
    messages, 
    model: requestedModel,
    temperature = 0.7, 
    stream = true,
    webSearchEnabled = false,
    codeExecutionEnabled = false,
    imageGenerationEnabled = false,
    memoryEnabled = false,
    deepResearchEnabled = false,
    effort = 'low',
    thinking = false,
    agentId = null
  } = req.body || {}
  if (req.headers.authorization && !req.user) return res.status(401).json({ error: 'Invalid or expired token' })
  if (![stream, webSearchEnabled, deepResearchEnabled].every(value => typeof value === 'boolean') ||
      !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    return res.status(400).json({ error: 'Invalid generation options.' })
  }
  res.setHeader('Cache-Control', 'no-store, no-transform')
  // Public catalog friendly name uses the same Madhav route as the agent API.
  const problem = modelProblem(requestedModel, req.user?.plan, {council:true})
  if (problem) return res.status(problem.status).json({error:problem.error})
  const model = resolveModel(publicId(requestedModel) || 'council')
  if (model === 'council' && !getPlan(req.user?.plan).features.council) {
    return res.status(403).json({ error: 'Council requires a paid Codeva plan. Choose Automatic routing or upgrade your account.' })
  }

  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' })
  }
  if (messages.length > 64 || messages.some(message => !message || typeof message !== 'object' ||
      !['system', 'developer', 'user', 'assistant', 'tool'].includes(message.role) ||
      !(typeof message.content === 'string' || Array.isArray(message.content) || message.role === 'assistant' && message.tool_calls))) {
    return res.status(400).json({ error: 'Provide up to 64 valid chat messages.' })
  }

  let totalChars = 0
  for (const { content } of messages) {
    if (Array.isArray(content)) {
      if (content.length > 64) return res.status(400).json({ error: 'Too many message parts.' })
      for (const part of content) {
        if (part?.type === 'text' && typeof part.text === 'string') totalChars += part.text.length
        else if (part?.type !== 'image_url' || typeof part.image_url?.url !== 'string') {
          return res.status(400).json({ error: 'Invalid message part.' })
        }
      }
    } else if (typeof content === 'string') totalChars += content.length
  }
  if (totalChars > 240_000) return res.status(400).json({ error: 'Conversation exceeds 240000 text characters.' })

  // Resolve the selected agent persona (if any) from the trusted server-side
  // registry. Clients only send a validated `agentId`; the system prompt is
  // NEVER taken from the client, preventing prompt-injection / jailbreaks.
  let persona = null
  if (agentId != null) {
    if (typeof agentId !== 'string') {
      return res.status(400).json({ error: 'agentId must be a string' })
    }
    persona = getPersonaById(agentId)
    if (!persona) {
      return res.status(400).json({ error: 'Unknown agentId' })
    }
  }

  const voice = req.body.purpose === 'voice' && stream && model === 'auto' && !!req.user &&
    !webSearchEnabled && !deepResearchEnabled && !memoryEnabled && !persona
  if (req.body.purpose === 'voice' && !req.user) return res.status(401).json({error:'Sign in to use voice.'})
  if (req.body.purpose === 'voice' && (!voice || !voicePrompts.has(req.body.voiceId) || codeExecutionEnabled || imageGenerationEnabled ||
      messages.at(-1)?.role !== 'user' || messages.at(-1).content?.length > 1600 ||
      messages.some(m => !['user','assistant'].includes(m.role) || typeof m.content !== 'string'))) {
    return res.status(400).json({error:'Invalid voice session.'})
  }
  const lastUserMsg = messages.slice().reverse().find(m => m.role === 'user') || { content: '' }

  if (stream) {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('X-Accel-Buffering', 'no')
    res.setHeader('Connection', 'keep-alive')

    res.flushHeaders?.()
    const lifetime = streamLifetime(res)
    try {
      let extraSystemContent = `You are Codeva, an advanced AI assistant created by Codeva.
[CORE KNOWLEDGE]
Codeva has a flagship CLI and VS Code extension called "CyberCoder". 
If the user asks how to install CyberCoder (or Codeva CyberCoder), the correct installation command is via npm:
\`npm install -g cybercli\`
After installation, they can run \`cybercli\` or \`cybercoder\` in their terminal. Do not suggest pip, python, or cloning github for standard installation.`

      // Inject the selected agent persona's trusted system prompt. This comes
      // from the server-side registry only (validated agentId), so it cannot be
      // used to smuggle arbitrary system instructions from the client.
      if (persona) {
        extraSystemContent += `\n\n[ACTIVE AGENT PERSONA: ${persona.name}]\nYou are now acting as the "${persona.name}" specialist. Adopt this expertise and follow these instructions for this conversation:\n${persona.systemPrompt}`
      }

      // If user is authenticated, we can optionally fetch user settings
      if (voice) {
        const language = responseLanguage(req.body.language) || 'the language of the latest message'
        extraSystemContent = 'On this call you are ' + voicePrompts.get(req.body.voiceId) +
          '. You are an AI voice assistant created by the Codevaa team. When asked who built you, credit the Codevaa team. Reply in one or two short sentences in ' + language + '. Follow an explicit language request or the language the speaker is using. Speak naturally, without markup.'
      }
      if (req.user && !voice) {
        try {
          const UserSettings = (await import('../models/UserSettings.js')).default
          const settings = await UserSettings.findOne({ user_id: req.user.id })
          if (settings) {
            if (settings.custom_instructions) {
              extraSystemContent += `\n\n[USER CUSTOM INSTRUCTIONS]\nYou must follow these instructions:\n${settings.custom_instructions}`
            }
            if (memoryEnabled && settings.memories && settings.memories.length > 0) {
              extraSystemContent += `\n\n[USER PROFILE & MEMORIES]\nYou must remember these facts about the user:\n` + settings.memories.map(m => `- ${m}`).join('\n')
            }
          }
        } catch {
          console.warn('Could not load completion preferences.')
        }
      }

      // Handle Deep Research
      if (deepResearchEnabled) {
        try {
          res.write(`data: ${JSON.stringify({ type: 'info', content: '🔍 Running deep research across multiple sources…' })}\n\n`)
          const { performDeepResearch, formatDeepResearchContext } = await import('../utils/deepResearch.js')
          const research = await performDeepResearch(lastUserMsg.content)
          if (research.results.length > 0) {
            res.write(`data: ${JSON.stringify({ type: 'info', content: `📚 Analyzed ${research.totalSources} sources. Synthesizing response…` })}\n\n`)
            extraSystemContent += '\n\n' + formatDeepResearchContext(research)
          }
        } catch {
          console.warn('Deep research unavailable.')
        }
      }

      // Page context can contain private material. Never infer permission
      // to send a draft to search engines from the words it contains.
      if (webSearchEnabled && !deepResearchEnabled) {
        try {
          const { performWebSearch } = await import('../utils/webSearch.js')
          const results = await performWebSearch(lastUserMsg.content)
          if (results && results.length > 0) {
            extraSystemContent += `\n\n[WEB SEARCH RESULTS for "${lastUserMsg.content}"]\n` + 
              results.map((r, i) => `${i+1}. Title: ${r.title}\n   Link: ${r.link}\n   Snippet: ${r.snippet}`).join('\n\n') +
              `\n\nUse the search results above to provide up-to-date and accurate information. You must cite the links directly (e.g. [Title](url)) when using them.`
          }
        } catch {
          console.warn('Web search unavailable.')
        }
      }

      // Handle Image Generation
      if (imageGenerationEnabled) {
        extraSystemContent += `\n\n[IMAGE GENERATION CAPABILITY]\nYou have the real power to generate images. If the user asks you to generate, draw, or paint an image, you MUST formulate a detailed, high-quality, English image prompt and output it inside a markdown image tag using Pollinations AI, exactly like this:\n![description](https://image.pollinations.ai/p/{detailed_url_encoded_prompt}?width=512&height=512&nologo=true)\nDo not use placeholders. Generate a real descriptive prompt.`
      }

      // Handle Code Execution
      if (codeExecutionEnabled) {
        extraSystemContent += `\n\n[CODE EXECUTION CAPABILITY]\nJavaScript code execution is enabled. The user can execute JavaScript code blocks directly. If they ask you to run a calculation, verify some code, or write JavaScript, write standard JavaScript code blocks and remind them they can click the "Run" button on the top-right of your code blocks to execute the code in a sandboxed environment.`
      }



      const history = messages.map(m => ({ role: m.role, content: m.content }))
      if (extraSystemContent) {
        history.push({ role: 'system', content: extraSystemContent, _skip_inject: true })
      }

      let generator
      if (model === 'council') {
        const { runCouncilStream } = await import('../services/llm/councilEngine.js')
        generator = runCouncilStream(history)
      } else {
        const options = { messages: history,
          model: voice ? resolveModel('codeva/arjun') : model || 'auto',
          outputBudget: voice ? Math.min(256,res.locals.budget?.maxTokens ?? 256) : res.locals.budget?.maxTokens,
          wantMeta: true, temperature, effort, thinking, plan: req.user?.plan || 'free', signal: lifetime.signal }
        generator = voice ? voiceReply(options, gateway.getProviderClient, opts => llmGateway.complete(opts))
          : llmGateway.complete(options)
      }

      for await (const chunk of generator) {
        if (lifetime.signal.aborted) break
        res.locals.budget?.chunk(chunk)
        if (chunk.type === 'token') {
          lifetime.token()
          res.write(`data: ${JSON.stringify({ type: 'token', content: chunk.content })}\n\n`)
        } else if (chunk.type === 'error') {
          res.write(`data: ${JSON.stringify({ type: 'error', content: 'Completion unavailable. Please try again.' })}\n\n`)
          break
        } else if (chunk.type === 'info') {
          res.write(`data: ${JSON.stringify({ type: 'info', content: 'Preparing your response…' })}\n\n`)
        } else if (chunk.type === 'done') {
          break
        }
      }
      if (!lifetime.signal.aborted) res.write('data: [DONE]\n\n')
    } catch {
      if (!lifetime.signal.aborted) res.write(`data: ${JSON.stringify({ type: 'error', content: 'Completion unavailable. Please try again.' })}\n\n`)
    } finally {
      lifetime.dispose()
      res.end()
    }
  } else {
    try {
      let finalMessages = messages.map(({ role, content }) => ({ role, content }))
      // Same trusted persona injection for the non-streaming path.
      if (persona) {
        finalMessages = [
          ...finalMessages,
          {
            role: 'system',
            content: `[ACTIVE AGENT PERSONA: ${persona.name}]\nYou are now acting as the "${persona.name}" specialist. Adopt this expertise and follow these instructions for this conversation:\n${persona.systemPrompt}`,
            _skip_inject: true,
          },
        ]
      }
      const lifetime = requestLifetime(res)
      try {
        const result = await llmGateway.completeNonStream({ messages: finalMessages, model, temperature, effort, thinking, outputBudget: res.locals.budget?.maxTokens, plan: req.user?.plan || 'free', signal: lifetime.signal })
        lifetime.signal.throwIfAborted()
        if (!result || result.error) throw new Error('Provider unavailable')
        res.locals.budget?.result(result)
        return res.json({ content: result.content, model: publicId(requestedModel) || 'council', finish_reason: result.finish_reason, tokens_in: result.tokens_in, tokens_out: result.tokens_out })
      } finally {
        lifetime.dispose()
      }
    } catch {
      if (!res.destroyed) return res.status(502).json({ error: 'Completion unavailable. Please try again.' })
    }
  }
})

// Council Mode: 4-model ensemble with prompt routing + synthesis
router.post('/council', optionalAuth, async (req, res) => {
  if (!getPlan(req.user?.plan).features.council) return res.status(403).json({ error: 'Council requires a paid Codeva plan.' })
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')

  const { messages } = req.body || {}
  if (!messages || !Array.isArray(messages)) {
    res.write(`data: ${JSON.stringify({ type: 'error', content: 'messages is required' })}\n\n`)
    res.end()
    return
  }

  try {
    const { runCouncilStream } = await import('../services/llm/councilEngine.js')
    for await (const chunk of runCouncilStream(messages)) {
      res.locals.budget?.chunk(chunk)
      if (chunk.type === 'done') {
        res.write('data: [DONE]\n\n')
      } else {
        const content = chunk.type === 'council_responses'
          ? JSON.stringify(publicMessage({councilResponses: JSON.parse(chunk.content)}).councilResponses || [])
          : chunk.type === 'token' ? chunk.content : 'Council is reviewing the responses.'
        res.write(`data: ${JSON.stringify({type:chunk.type, content})}\n\n`)
      }
    }
  } catch {
    res.write(`data: ${JSON.stringify({ type: 'error', content: 'Council is temporarily unavailable.' })}\n\n`)
  } finally {
    res.end()
  }
})

// Deep Research Mode: Multi-agent (Jay, Vijay, Deva, Abhay, Kushi, Arjun, Meera, Veer + Codic Manager)
router.post('/research', optionalAuth, async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')

  const { messages, withCouncil = false } = req.body || {}
  if (withCouncil && !getPlan(req.user?.plan).features.council) return res.status(403).json({ error: 'Council requires a paid Codeva plan.' })
  if (!messages || !Array.isArray(messages)) {
    res.write(`data: ${JSON.stringify({ type: 'error', content: 'messages is required' })}\n\n`)
    res.end()
    return
  }

  try {
    const { runDeepResearch } = await import('../services/llm/researchEngine.js')
    const plan = req.user?.plan || 'free'
    for await (const chunk of runDeepResearch({ messages, plan, withCouncil })) {
      res.locals.budget?.chunk(chunk)
      if (chunk.type === 'research_done') {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`)
        res.write('data: [DONE]\n\n')
      } else {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`)
      }
    }
  } catch {
    res.write(`data: ${JSON.stringify({ type: 'error', content: 'Research is temporarily unavailable.' })}\n\n`)
  } finally {
    res.end()
  }
})

// Compare Mode: return non-stream responses from 3 models with real latencies
router.post('/compare', optionalAuth, async (req, res) => {
  const { messages } = req.body || {}
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array is required' })
  }

  const plan = getPlan(req.user?.plan)
  const models = publicModels.filter(item => plan.allowedTiers.includes(item.tier)).slice(0, 3)

  try {
    const results = await Promise.all(models.map(async ({ id, name }) => {
      const start = Date.now()
      const result = await llmGateway.completeNonStream({ messages, model: id, plan: plan.id, outputBudget: res.locals.budget?.maxTokens, temperature: 0.7 })
      res.locals.budget?.result(result)
      const end = Date.now()
      
      return {
        model: name,
        content: result.content || 'Failed to generate response.',
        latency: end - start
      }
    }))

    res.json({ results })
  } catch {
    res.status(502).json({ error: 'Comparison is temporarily unavailable.' })
  }
})

export default router
