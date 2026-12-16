import assert from 'node:assert/strict'
import path from 'node:path'

const PAGE = `<html><body style="font:16px sans-serif;margin:24px">
<textarea id="ta" style="width:420px;height:90px"></textarea><br>
<input id="inp" type="text" style="width:420px;height:32px"><br>
<div id="ce" contenteditable="true" style="width:420px;min-height:70px;border:1px solid #888"></div><br>
<input id="pw" type="password" style="width:300px;height:30px"><br>
<section data-private><textarea id="private"></textarea></section>
<label for="labelled">One-time code</label><input id="labelled" style="height:30px">
<input id="masked" type="text" style="-webkit-text-security:disc;height:30px"><br>
<iframe id="frame" style="width:460px;height:140px" srcdoc="<textarea id='ifr' style='width:400px;height:80px'></textarea>"></iframe>
<div id="host"></div>
<script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML="<textarea id='sh' style='width:420px;height:80px'></textarea>"</script>
</body></html>`

// Worker-side stand-in for POST /writing/check. Text containing "bad502" gives
// a 502 with a request id, "hang" a timeout, anything else flags "teh".
function installMock() {
  globalThis.__prevFetch = globalThis.__prevFetch || globalThis.fetch
  globalThis.writingChecks = 0
  globalThis.inlineRewrites = []
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/completions/rewrite')) {
      const body = JSON.parse(options.body)
      globalThis.inlineRewrites.push(body)
      if (body.mode === 'formal') await new Promise(resolve => setTimeout(resolve, 800))
      return Response.json({ original: body.text, mode: body.mode, rewritten: 'Please send the report.' })
    }
    if (!String(url).endsWith('/writing/check')) return globalThis.__prevFetch(url, options)
    globalThis.writingChecks++
    const body = JSON.parse(options.body)
    if (body.text.includes('bad502')) return Response.json({ error: 'AI proofreading is temporarily unavailable. Please try again.', requestId: 'req-502' }, { status: 502 })
    if (body.text.includes('hang')) throw new Error('The operation was aborted due to timeout')
    const target = body.text.slice(body.range.start, body.range.end), at = target.indexOf('teh')
    return Response.json({ requestId: 'req-ok', tone: 'neutral', language: 'English', issues: at < 0 ? [] : [{ original: 'teh', suggestion: 'the', type: 'spelling', reason: 'Spelling', start: body.range.start + at }] })
  }
}

export async function runFieldEngineChecks({ context, worker, screenshots }) {
  const credentialKeys = ['authToken', 'authRefreshToken', 'authExpiresAt', 'userInfo', 'extensionSignedOut', 'settings']
  const saved = await worker.evaluate(keys => chrome.storage.local.get(keys), credentialKeys)
  assert.ok(saved.authToken, 'the field checks start signed in')
  await worker.evaluate(installMock)
  // Exercise the closed shadow roots used by the shipped extension first.
  await context.route('https://fields.codeva-fixture.test/**', route => route.fulfill({ contentType: 'text/html', body: PAGE }))
  const normal = await context.newPage()
  await normal.goto('https://fields.codeva-fixture.test/')
  await normal.locator('#ta').fill('Fix teh cat today.')
  await normal.locator('codeva-field-ui[data-state="consent"]').first().waitFor({ state: 'attached' })
  assert.equal(await normal.locator('codeva-field-ui').first().evaluate(host => host.shadowRoot), null)
  assert.ok(await normal.locator('codeva-field-ui').first().evaluate(host => Number(host.dataset.rects) > 0))
  await normal.locator('#ta').press('Alt+Shift+w')
  await normal.waitForFunction(() => document.activeElement?.tagName === 'CODEVA-CARD-UI')
  await normal.keyboard.press('Escape')
  await normal.waitForFunction(() => document.activeElement?.id === 'ta')
  await normal.close()
  await worker.evaluate(() => chrome.storage.local.set({ settings: { grammar: true, floatingIcon: true, debugOpenShadow: true } }))
  const page = await context.newPage()
  await page.setViewportSize({ width: 900, height: 700 })
  await page.goto('https://fields.codeva-fixture.test/')
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-codeva-fields'))

  // First-run consent gate: offline underlines appear, but no field text is sent
  // to /writing/check until consent is granted through the badge notice.
  const consentBaseline = await worker.evaluate(() => globalThis.writingChecks)
  await page.locator('#ta').click(); await page.locator('#ta').fill('Fix teh cat today.')
  await page.locator('codeva-field-ui .badge[data-state="consent"]').first().waitFor({ state: 'attached', timeout: 15000 })
  await page.locator('codeva-field-ui .u:visible').first().waitFor()
  await page.waitForTimeout(1200)
  assert.equal(await worker.evaluate(() => globalThis.writingChecks), consentBaseline, 'no text is sent before consent')
  await page.locator('codeva-field-ui .badge[data-state="consent"]').first().click()
  const consentPanel = page.locator('codeva-card-ui .card:visible')
  await consentPanel.waitFor()
  assert.ok((await consentPanel.innerText()).includes('Turn on writing checks'))
  assert.equal(await consentPanel.getByText('Rewrite field').count(), 0)
  await consentPanel.getByText('Review suggestions').click()
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  assert.equal(await page.locator('#ta').inputValue(), 'Fix the cat today.')
  assert.equal(await worker.evaluate(() => globalThis.writingChecks), consentBaseline)
  await page.locator('codeva-field-ui .badge[data-state="consent"]').first().click()
  await page.locator('codeva-card-ui button.act.primary:visible', { hasText: 'Turn on checking' }).click()
  assert.equal(await worker.evaluate(() => chrome.storage.local.get('writingConsent').then(r => r.writingConsent)), true)
  // Reload so the remaining checks start from a clean, consented state.
  await page.reload()
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-codeva-fields'))

  // Underline, hover card and fix on one field. `scope` is a page or frame locator root.
  async function underlineAndFix(scope, field, typed, read, expected, shot) {
    await field.click()
    await field.fill(typed)
    const underline = scope.locator('codeva-field-ui[data-state="issues"] .u:visible').first()
    await underline.waitFor({ timeout: 15000 })
    const box = await underline.boundingBox()
    assert.ok(box, 'AI underline remains visible until the fix')
    if (shot) await page.screenshot({ path: path.join(screenshots, shot) })
    await page.mouse.move(box.x + box.width / 2, box.y + 1)
    const card = scope.locator('codeva-card-ui .card:visible')
    await card.waitFor({ timeout: 5000 })
    const text = await card.innerText()
    assert.ok(text.includes('teh') && text.includes('the'), text)
    assert.ok(!text.includes('offline check'), 'the AI result replaces the offline one')
    await scope.locator('codeva-card-ui button.act.primary:visible').click()
    await page.waitForFunction(() => true)
    assert.equal(await read(), expected)
  }

  await underlineAndFix(page, page.locator('#ta'), 'Fix teh cat today.', () => page.locator('#ta').inputValue(), 'Fix the cat today.', 'fields-textarea.png')
  await underlineAndFix(page, page.locator('#inp'), 'Fix teh cat today.', () => page.locator('#inp').inputValue(), 'Fix the cat today.')
  await underlineAndFix(page, page.locator('#ce'), 'Fix teh cat today.', () => page.locator('#ce').innerText(), 'Fix the cat today.')
  const inFrame = page.frameLocator('#frame')
  await underlineAndFix(inFrame, inFrame.locator('#ifr'), 'Fix teh cat today.', () => inFrame.locator('#ifr').inputValue(), 'Fix the cat today.')
  await underlineAndFix(page, page.locator('#sh'), 'Fix teh cat today.', () => page.locator('#sh').inputValue(), 'Fix the cat today.')

  // Step through fixes with the badge and undo the exact change made.
  const draft = page.locator('#ta')
  await draft.fill('Fix teh cat today. Fix teh cat again.')
  await page.locator('codeva-field-ui[data-state="issues"][data-issues="2"] .badge:visible').click()
  await page.getByRole('button', { name: 'Review suggestions' }).click()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Fix', exact: true }).click()
  assert.equal(await draft.inputValue(), 'Fix teh cat today. Fix the cat again.')
  await page.locator('codeva-field-ui[data-state="issues"] .badge:visible').click()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  assert.equal(await draft.inputValue(), 'Fix teh cat today. Fix teh cat again.')

  const openReview = async () => {
    await draft.press('Alt+Shift+w')
    await page.locator('codeva-card-ui .card:visible').waitFor()
  }
  const choose = name => consentPanel.getByRole('button', { name, exact: true }).click()
  await openReview()
  await choose('Redo')
  assert.equal(await draft.inputValue(), 'Fix teh cat today. Fix the cat again.')
  await openReview(); await choose('Undo')
  await openReview()
  await page.keyboard.press('Enter')
  await page.getByText('Spelling · 1 of 2', { exact: true }).waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await page.getByText('Spelling · 1 of 1', { exact: true }).waitFor()
  await page.screenshot({ path: path.join(screenshots, 'fields-review.png') })
  await page.keyboard.press('Escape')
  assert.equal(await draft.evaluate(el => document.activeElement === el), true)
  await openReview(); await choose('Restore dismissed')
  await choose('Fix all')
  assert.equal(await draft.inputValue(), 'Fix the cat today. Fix the cat again.')
  await openReview(); await choose('Undo')
  assert.equal(await draft.inputValue(), 'Fix teh cat today. Fix teh cat again.')

  // The preview must be opt-in, passage-scoped and inert after the field changes.
  const passage = 'I was wondering if you could send the report.'
  const original = `Hello team! ${passage} Thanks.`
  await draft.fill(original)
  const preview = async style => {
    await draft.evaluate((el, size) => el.setSelectionRange(12, 12 + size), passage.length)
    await openReview(); await choose('Rewrite selection'); await choose(style)
  }
  await preview('Shorten')
  await page.getByRole('button', { name: 'Apply rewrite' }).waitFor()
  assert.equal(await page.locator('.cv-toolbar').isVisible(), false)
  assert.equal(await draft.inputValue(), original)
  const requests = await worker.evaluate(() => globalThis.inlineRewrites)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].text, passage)
  assert.equal(requests[0].mode, 'shorter')
  await page.screenshot({ path: path.join(screenshots, 'fields-rewrite.png') })
  await choose('Read final text')
  assert.equal(await consentPanel.locator('.diff:visible').innerText(), 'Please send the report.')
  await choose('Show changes')
  assert.equal(await consentPanel.locator('.diff:visible ins').innerText(), 'Please')
  await choose('Apply rewrite')
  assert.equal(await draft.inputValue(), 'Hello team! Please send the report. Thanks.')
  await openReview(); await choose('Undo')
  assert.equal(await draft.inputValue(), original)
  await preview('Professional')
  await draft.fill('A different draft.')
  await page.waitForTimeout(1000)
  assert.equal(await page.locator('codeva-card-ui .card:visible').count(), 0)
  assert.equal(await draft.inputValue(), 'A different draft.')

  // Sensitive fields are never wrapped or sent.
  await page.waitForTimeout(1500) // let the re-check after the last fix settle
  const before = await worker.evaluate(() => globalThis.writingChecks)
  const hosts = await page.locator('codeva-field-ui').count()
  await page.locator('#pw').click(); await page.locator('#pw').fill('teh secret value.')
  for (const field of ['private', 'labelled', 'masked']) {
    await page.locator('#' + field).fill('teh private value.')
    await page.locator('#' + field).press('Alt+Shift+w')
    assert.equal(await page.locator('codeva-card-ui .card:visible').count(), 0)
  }
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('codeva-field-ui').count(), hosts)
  assert.equal(await worker.evaluate(() => globalThis.writingChecks), before)

  // Diagnostics: 502 with request id, then timeout.
  const badge = page.locator('codeva-field-ui .badge:visible')
  await page.locator('#ta').click(); await page.locator('#ta').fill('This has bad502 text.')
  await page.locator('codeva-field-ui .badge[data-state="unavailable"]').first().waitFor({ state: 'attached', timeout: 15000 })
  const failed = await badge.first().getAttribute('title')
  assert.match(failed, /HTTP 502/); assert.match(failed, /req-502/)
  await page.locator('#ta').fill('Please hang on.')
  await page.waitForFunction(() => [...document.querySelectorAll('codeva-field-ui')].some(host => host.shadowRoot.querySelector('.badge')?.title.includes('too long')), null, { timeout: 15000 })

  // Signed out: offline rules still underline, badge offers Sign in.
  await worker.evaluate(() => chrome.storage.local.remove(['authToken', 'authRefreshToken', 'authExpiresAt', 'userInfo']))
  await page.locator('#ta').fill('Fix teh cat today.')
  await page.locator('codeva-field-ui .badge[data-state="signed-out"]').first().waitFor({ state: 'attached', timeout: 15000 })
  await page.locator('codeva-field-ui .u:visible').first().waitFor()
  await badge.first().click()
  const panel = page.locator('codeva-card-ui .card:visible')
  await panel.waitFor()
  assert.ok((await panel.innerText()).includes('Signed out'))
  await page.screenshot({ path: path.join(screenshots, 'fields-signed-out.png') })
  const [signIn] = await Promise.all([
    context.waitForEvent('page', { timeout: 30000 }),
    page.locator('codeva-card-ui button.act:visible', { hasText: 'Sign in' }).click(),
  ])
  await signIn.waitForURL(/\/auth\/login\?from=extension$/)
  assert.match(signIn.url(), /\/auth\/login\?from=extension$/)
  await signIn.close()

  await page.close()
  await context.unroute('https://fields.codeva-fixture.test/**')
  await worker.evaluate(saved => chrome.storage.local.set(saved), Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== undefined)))
  return ['first-run consent and local review', 'field underlines on textarea, input, contenteditable, iframe and shadow DOM', 'hover card and fix', 'keyboard dismissal, restore, bulk fix, undo and redo', 'inline selection rewrite and stale response rejection', 'private, masked and sensitive fields skipped', '502 and timeout diagnostics', 'signed-out state and legacy website sign-in']
}
