import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from '../../backend/node_modules/playwright/index.mjs'

// A disposable browser connects the packaged UI to the real writing routes.
// Only identity, provider and credit dependencies use test doubles.
const express = createRequire(new URL('../../backend/package.json', import.meta.url))('express')
const fixture = 'header.' + Buffer.from(JSON.stringify({ sub: 'test-editor' })).toString('base64url') + '.signature'
const auth = (req, res, next) => {
  if (req.headers.authorization !== 'Bearer ' + fixture) return res.sendStatus(401)
  req.user = { id: 'test-editor', plan: 'pro' }
  next()
}
const calls = []
let credits = 20
mock.module('../../backend/src/middleware/auth.js', { namedExports: { requireAuth: auth, optionalAuth: auth } })
mock.module('../../backend/src/services/billing/credits.js', { namedExports: {
  estimateWritingCredits: () => 1,
  creditLedger: { balance: async () => ({ remaining: credits }), charge: async () => credits-- > 0 },
} })
mock.module('../../backend/src/services/agents/registry.js', { namedExports: { getPersonaById: () => null } })
mock.module('../../backend/src/services/llm/gateway.js', { namedExports: {
  llmGateway: { async completeNonStream({ messages, plan, task }) {
    const text = messages.at(-1).content
    calls.push({ plan, task, text })
    if (messages[0].content.includes('writing editor')) return { content: 'Please share the sketch by Friday.' }
    const issues = text.includes('drafft') ? [{ original: 'drafft', suggestion: 'draft', type: 'spelling',
      reason: 'Use a single “f” in draft.', start: text.indexOf('drafft') }] : []
    return { content: JSON.stringify({ issues, tone: 'friendly', language: 'English' }) }
  } },
} })

test('packaged MV3 → Express writing routes → user-reviewed correction, rewrite, credit limit', async t => {
  const extension = process.env.CODIC_EXTENSION_DIR || fileURLToPath(new URL('../', import.meta.url))
  const screenshots = fileURLToPath(new URL('../dist/screenshots/', import.meta.url))
  await mkdir(screenshots, { recursive: true })
  const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`], viewport: { width: 930, height: 640 } })
  t.after(() => context.close())
  context.setDefaultTimeout(10000)
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const app = express()
  const allowed = 'chrome-extension://' + new URL(worker.url()).host
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', allowed)
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization')
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  app.use(express.json())
  app.use('/api/v1/writing', (await import('../../backend/src/routes/writing.routes.js')).default)
  app.use('/api/v1/completions', (await import('../../backend/src/routes/completions.routes.js')).default)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  await worker.evaluate(async ({ fixture, origin }) => {
    const request = fetch.bind(globalThis)
    globalThis.fetch = async (input, options) => {
      const url = new URL(input)
      if (!['/api/v1/writing/check', '/api/v1/completions/rewrite'].includes(url.pathname)) throw new Error('Unexpected endpoint')
      return request(origin + url.pathname, options)
    }
    await chrome.storage.local.set({ authToken: fixture, authExpiresAt: Date.now() / 1000 + 3600,
      writingConsent: true, settings: { debugOpenShadow: true, grammar: true, theme: 'light' } })
  }, { fixture, origin: 'http://127.0.0.1:' + server.address().port })
  const page = await context.newPage()
  await page.route('https://editor.test/**', route => route.fulfill({ contentType: 'text/html', body: `
    <!doctype html><title>New message</title>
    <style>
      body{margin:0;background:#f4f3ef;font:16px "Segoe UI",sans-serif;color:#292b27}
      article{margin:44px auto;width:720px;background:#fff;box-shadow:0 12px 42px #0001;border:1px solid #e7e7e3;border-radius:18px}
      h1{font-size:19px;margin:0;padding:20px 28px}
      p{margin:0 28px;border-block:1px solid #e8e8e5;padding:14px 0;font-size:14px;color:#5a6056}
      b{padding-left:20px;color:#262b23}
      textarea{border:0;outline:0;background:none;resize:none;box-sizing:border-box;padding:22px 28px;width:100%;height:374px;font:16px/1.6 "Segoe UI"}
    </style><article><h1>New message</h1><p>To <b>Design team</b></p><textarea></textarea></article>` }))
  await page.goto('https://editor.test/')
  const draft = page.locator('textarea')
  const passage = 'I was wondering if you could share the sketch by Friday.'
  await draft.fill(`Thanks for the drafft. ${passage}`)
  await page.locator('.badge[data-state="issues"]').waitFor()
  await draft.press('Alt+Shift+w')
  const button = name => page.getByRole('dialog').getByRole('button', { name, exact: true })
  await button('Review suggestions').click()
  await page.getByText('Use a single “f” in draft.').waitFor()
  await page.screenshot({ path: path.join(screenshots, 'writing-stack-correction.png') })
  await button('Fix').click()
  const corrected = 'Thanks for the draft. ' + passage
  assert.equal(await draft.inputValue(), corrected)
  await page.locator('.badge[data-state="clean"]').waitFor()
  await draft.evaluate((field, length) => field.setSelectionRange(field.value.length - length, field.value.length), passage.length)
  await draft.press('Alt+Shift+w')
  await button('Rewrite selection').click()
  await button('Shorten').click()
  await button('Apply rewrite').waitFor()
  assert.equal(await draft.inputValue(), corrected)
  assert.deepEqual(calls.at(-1), { text: passage, plan: 'pro', task: 'writing' })
  await page.screenshot({ path: path.join(screenshots, 'writing-stack-rewrite.png') })
  await button('Apply rewrite').click()
  assert.equal(await draft.inputValue(), 'Thanks for the draft. Please share the sketch by Friday.')
  await page.locator('.badge[data-state="clean"]').waitFor()
  await draft.press('Alt+Shift+w')
  await button('Undo').click()
  assert.equal(await draft.inputValue(), corrected)
  assert.equal(credits, 20 - calls.length)
  credits = 0
  const count = calls.length
  await draft.press('Alt+Shift+w')
  await button('Rewrite field').click()
  await button('Simplify').click()
  await page.getByText(/used all of your writing credits/).waitFor()
  assert.equal(await draft.inputValue(), corrected)
  assert.equal(calls.length, count)
})
