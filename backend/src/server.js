import dns from 'dns'
try {
  dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1'])
} catch (err) {
  console.warn('Failed to set custom DNS servers:', err.message)
}

import './config/env.js'
import connectMongoDB from './config/database.js'
import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import mongoSanitize from 'express-mongo-sanitize'
import cookieParser from 'cookie-parser'
import path from 'path'
import { fileURLToPath } from 'url'

import authRoutes from './routes/auth.routes.js'
import { generationBudget } from './middleware/generationBudget.js'
import chatRoutes from './routes/chat.routes.js'
import completionsRoutes from './routes/completions.routes.js'
import careersRoutes from './routes/careers.routes.js'
import modelsRoutes from './routes/models.routes.js'
import settingsRoutes from './routes/settings.routes.js'
import personasRoutes from './routes/personas.routes.js'
import foldersRoutes from './routes/folders.routes.js'
import snippetsRoutes from './routes/snippets.routes.js'
import usageRoutes from './routes/usage.routes.js'
import {naradRoutes} from './routes/narad.routes.js'
import ttsRoutes from './routes/tts.routes.js'
import { installLiveVoice } from './services/tts/live.js'
import stripeRoutes from './routes/stripe.routes.js'
import searchRoutes from './routes/search.routes.js'
import webhookRoutes from './routes/webhook.routes.js'
import apiKeysRoutes from './routes/apiKeys.routes.js'
import executeRoutes from './routes/execute.routes.js'
import imagesRoutes from './routes/images.routes.js'
import contactRoutes from './routes/contact.routes.js'
import projectsRoutes from './routes/projects.routes.js'
import dossierRoutes from './routes/dossier.routes.js'
import { fork } from 'node:child_process'
import { useFallbackMode } from './utils/fallbackDb.js'
import stylesRoutes from './routes/styles.routes.js'
import workflowsRoutes from './routes/workflows.routes.js'
import inviteRoutes from './routes/invite.routes.js'
import feedbackRoutes from './routes/feedback.routes.js'
import supportRoutes from './routes/support.routes.js'
import cliRoutes from './routes/cli.routes.js'
import downloadsRoutes from './routes/downloads.routes.js'
import editorUpdatesRoutes from './routes/editorUpdates.routes.js'
import v1Routes from './routes/v1.routes.js'
import agentRoutes from './routes/agent.routes.js'
import agentsRoutes from './routes/agents.routes.js'
import ideRoutes from './routes/ide.routes.js'
import statusRoutes from './routes/status.routes.js'
import { startProviderCanaries } from './services/llm/providerCanary.js'
import { browserProviders } from './services/llm/browserProviders.js'
import { getProviderClient } from './services/llm/gateway.js'
import orgRoutes from './routes/org.routes.js'
import huntRoutes from './routes/hunt.routes.js'
import compareRoutes from './routes/compare.routes.js'
import brahmaRoutes from './routes/brahma.routes.js'
import codicRoutes from './routes/codic.routes.js'
import coderRoutes from './routes/coder.routes.js'
import writingRoutes from './routes/writing.routes.js'
import http from 'http'
import ApiKey from './models/ApiKey.js'
import Feedback from './models/Feedback.js'


import { errorHandler } from './middleware/errorHandler.js'
import { requestLogger } from './middleware/requestLogger.js'
import { optionalAuth } from './middleware/auth.js'
import { PLANS } from './config/plans.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const app = express()
app.set('trust proxy', 1) // Trust first proxy (Render/Vercel) to fix express-rate-limit X-Forwarded-For issue
const PORT = process.env.PORT || 3000

// Security middleware — hardened CSP + additional headers
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "https:"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      connectSrc: ["'self'", "https://api.openai.com", "https://api.groq.com", "https://generativelanguage.googleapis.com", "https://api.anthropic.com", "https://*.supabase.co"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
  noSniff: true,
  xssFilter: true,
  frameguard: { action: 'deny' },
}))

app.use(cors({
  origin: (origin, callback) => {
    const whitelist = process.env.FRONTEND_URL?.split(',').map(value => value.trim()) || []
    const defaults = [
      'http://localhost:5173',
      'http://localhost:3000',
      'http://localhost:8081',
      'http://localhost:8082',
      'http://localhost:19006',
      'https://codeva-chat.vercel.app',
      'https://codeva.vercel.app',
      'https://cybermindcli.info',
      'https://www.cybermindcli.info'
    ]
    const extensionId = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin || '')?.[1]
    const allowedIds = process.env.CHROME_EXTENSION_IDS?.split(',').map(id => id.trim()).filter(Boolean)
    const isChromeExtension = extensionId && (!allowedIds?.length || allowedIds.includes(extensionId))
    if (!origin || whitelist.includes(origin) || defaults.includes(origin) || isChromeExtension) {
      callback(null, true)
    } else {
      callback(Object.assign(new Error('Not allowed by CORS'), { status: 403 }))
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID', 'X-CLI-Session'],
}))

// Auth/API specific strict rate limiting
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 mins
  max: 20, // limit to 20 requests per window for auth routes
  message: 'Too many auth requests from this IP, please try again after 15 minutes'
})

// Rate limiting — per-plan throughput from the single source of truth (plans.js).
const RATE_WINDOW_MS = 15 * 60 * 1000
const limiter = rateLimit({
  windowMs: RATE_WINDOW_MS,
  // Desktop and browser polls have independent shared MongoDB limits in codic.routes.
  skip: req => req.method === 'POST' && /^\/api\/v1\/codic\/auth-handoffs\/(pickup|status)\/?$/i.test(req.path),
  max: (req) => {
    const planId = req.user?.plan || 'free'
    const plan = PLANS[planId] || PLANS.free
    if (!req.user) return 500
    return Math.max(1000, Math.ceil((plan.requestsPerHour || 50) * 10))
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  handler: (req, res) => {
    res.status(429).json({
      error: 'Too many requests',
      retryAfter: Math.max(1, Math.ceil((Number(req.rateLimit.resetTime) - Date.now()) / 1000)),
    })
  },
})

// Apply auth limiter to auth and api-keys routes
app.use('/api/v1/auth', authLimiter)
app.use('/api/v1/api-keys', authLimiter)

app.use(optionalAuth)
app.use(limiter)

// Stripe webhook needs the RAW request body for signature verification, so it
// must be registered BEFORE the global JSON body parser below.
app.post('/api/v1/stripe/webhook', express.raw({ type: 'application/json' }), (req, res, next) => {
  import('./routes/stripe.routes.js').then((m) => m.handleWebhook(req, res, next)).catch(next)
})

// Body parsing and Cookie parsing
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))
app.use(cookieParser())
// Parse the body before removing MongoDB operators from user input.
app.use(mongoSanitize())

// Request logging
app.use(requestLogger)

// Health check and root endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage().rss,
    node: process.version,
  })
})

app.get('/', (req, res) => {
  res.json({ 
    message: 'Codeva API',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      api: '/api/v1',
      docs: '/api/v1/docs'
    }
  })
})

// Generation limits are separate from navigation, polling and authentication.
// Codic, writing and API credits have their own accounting paths.
app.post([
  '/api/v1/chat/:id/messages', '/api/v1/completions', '/api/v1/completions/council',
  '/api/v1/completions/compare', '/api/v1/compare', '/api/v1/completions/research',
], generationBudget)

// API routes
app.use('/api/v1/auth', authRoutes)
app.use('/api/v1/chat', chatRoutes)
app.use('/api/v1/completions', completionsRoutes)
app.use('/api/v1/careers', careersRoutes)
app.use('/api/v1/models', modelsRoutes)
app.use('/api/v1/settings', settingsRoutes)
app.use('/api/v1/personas', personasRoutes)
app.use('/api/v1/folders', foldersRoutes)
app.use('/api/v1/snippets', snippetsRoutes)
app.use('/api/v1/usage', usageRoutes)
app.use('/api/v1/tts', ttsRoutes)
app.use('/api/v1/narad/browser', naradRoutes())
app.use('/api/v1/stripe', stripeRoutes)
app.use('/api/v1/search', searchRoutes)
app.use('/api/v1/webhook', webhookRoutes)
app.use('/api/v1/api-keys', apiKeysRoutes)
app.use('/api/v1/execute', executeRoutes)
app.use('/api/v1/images', imagesRoutes)
app.use('/api/v1/art', imagesRoutes) // Alias for /images to bypass adblockers
app.use('/api/v1/contact', contactRoutes)
app.use('/api/v1/projects', projectsRoutes)
app.use('/api/v1/studio', dossierRoutes)
app.use('/api/v1/styles', stylesRoutes)
app.use('/api/v1/workflows', workflowsRoutes)
app.use('/api/v1/invite', inviteRoutes)
app.use('/api/v1/feedback', feedbackRoutes)
app.use('/api/v1/support', supportRoutes)
app.use('/api/v1/cli', cliRoutes)
app.use('/api/v1/downloads', downloadsRoutes)
app.use('/api/v1/editor-updates', editorUpdatesRoutes)
app.use('/api/v1/agent', agentRoutes)
app.use('/api/v1/agents',   agentsRoutes) // Curated persona registry (agency-agents)
app.use('/api/v1/ide',      ideRoutes)
app.use('/api/v1/status', statusRoutes)
app.use('/api/v1/orgs', orgRoutes)
app.use('/api/v1/hunt', huntRoutes)
app.use('/api/v1/compare', compareRoutes)
app.use('/api/v1/brahma', brahmaRoutes)
app.use('/api/v1/codic', codicRoutes)
app.use('/api/v1/coder', coderRoutes)
app.use('/api/v1/writing', writingRoutes)
app.use('/v1', v1Routes)


// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path })
})

// Error handler
app.use(errorHandler)

// Loading the app for a build check must not seed data, fork a worker or bind
// a public port. The normal node src/server.js entry point performs startup.
async function startServer() {
  const server = http.createServer({
    headersTimeout: 15000, requestTimeout: 90000, keepAliveTimeout: 5000,
  }, app)
  server.maxHeadersCount = 100
  installLiveVoice(server)
  await connectMongoDB()
  // Seed feedback testimonials if none exist
  try {
    const feedbackCount = await Feedback.countDocuments()
    if (feedbackCount === 0) {
      const defaultTestimonials = [
        {
          user_id: 'seed-user-1',
          name: 'Riya Mehta',
          initials: 'RM',
          quote: 'Council Mode completely changed how I analyse threat models. Three different AI perspectives on the same CVE in under 10 seconds — nothing else comes close.',
          role: 'Senior Security Researcher',
          company: 'Trail of Bits',
          stars: 5,
          accentColor: '#D97757',
        },
        {
          user_id: 'seed-user-2',
          name: 'James Okafor',
          initials: 'JO',
          quote: 'I switched from Claude Pro the moment I tried conversation branching. Being able to explore two hypotheses in parallel without losing context is a game-changer.',
          role: 'Staff Software Engineer',
          company: 'Linear',
          stars: 5,
          accentColor: '#D97757',
        },
        {
          user_id: 'seed-user-3',
          name: 'Sara Chen',
          initials: 'SC',
          quote: 'As a PhD student on a tight budget, having 200K+ free models is wild. Codeva lets me run literature reviews and summarise papers without paying a cent.',
          role: 'PhD Candidate',
          company: 'MIT CSAIL',
          stars: 5,
          accentColor: '#06B6D4',
        },
        {
          user_id: 'seed-user-4',
          name: 'Tomás Vélez',
          initials: 'TV',
          quote: "The ElevenLabs voice integration is silky smooth. I use it for hands-free code reviews while I'm in the gym. The audio quality beats every other AI voice I've tried.",
          role: 'Indie Developer',
          company: '',
          stars: 5,
          accentColor: '#10B981',
        },
        {
          user_id: 'seed-user-5',
          name: 'Priya Nair',
          initials: 'PN',
          quote: 'Custom Agents saved our team hours a week. We built a security-policy agent with our internal docs and now junior devs get instant, accurate answers without pinging us.',
          role: 'Head of Platform Security',
          company: 'Stripe',
          stars: 5,
          accentColor: '#F59E0B',
        },
        {
          user_id: 'seed-user-6',
          name: 'Luca Moretti',
          initials: 'LM',
          quote: "The fact that it's truly free — not some freemium bait-and-switch — is what won me over. I've recommended Codeva to my entire bootcamp cohort.",
          role: 'Full-Stack Developer',
          company: 'Freelance',
          stars: 5,
          accentColor: '#D97757',
        }
      ]
      await Feedback.insertMany(defaultTestimonials)
      console.log('Seeded default feedback testimonials into MongoDB.')
    }
  } catch (seedErr) {
    console.error('Error seeding testimonials:', seedErr.message)
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Codeva API server running on port ${PORT}`)
    if (process.env.LLM_CANARY_ROUTES || process.env.LLM_TOOL_CANARY_ROUTES) {
      const stop = startProviderCanaries(browserProviders({ forCanary: true }), getProviderClient)
      if (stop) server.once('close', stop)
    }
    if (!useFallbackMode() && process.env.DOSSIER_WORKER_ENABLED !== 'false') {
      const worker = fork(fileURLToPath(new URL('./services/dossier/worker.js', import.meta.url)), [], { stdio: 'inherit', windowsHide: true })
      worker.on('error', () => console.error('Dossier worker could not start'))
      process.once('exit', () => worker.kill())
    }

    // ── Keep-alive self-ping (prevents Render cold-start) ──
    // Render free tier spins down after 15 min idle. Self-ping every 10 min keeps it warm.
    if (process.env.NODE_ENV === 'production' && process.env.SELF_URL) {
      setInterval(() => {
        fetch(`${process.env.SELF_URL}/health`)
          .then(() => console.log('[KeepAlive] Self-ping OK'))
          .catch(() => {})
      }, 10 * 60 * 1000) // every 10 minutes
    }
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startServer().catch(() => {
    console.error('API server startup failed.')
    process.exitCode = 1
  })
}

export default app
