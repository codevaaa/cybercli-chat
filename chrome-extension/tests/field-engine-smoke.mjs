import assert from 'node:assert/strict'
import path from 'node:path'

const PAGE = `<html><body style="font:16px sans-serif;margin:24px">
<textarea id="ta" style="width:420px;height:90px"></textarea><br>
<input id="inp" type="text" style="width:420px;height:32px"><br>
<div id="ce" contenteditable="true" style="width:420px;min-height:70px;border:1px solid #888"></div><br>
<input id="pw" type="password" style="width:300px;height:30px"><br>
<iframe id="frame" style="width:460px;height:140px" srcdoc="<textarea id='ifr' style='width:400px;height:80px'></textarea>"></iframe>
<div id="host"></div>
<script>document.getElementById('host').attachShadow({mode:'open'}).innerHTML="<textarea id='sh' style='width:420px;height:80px'></textarea>"</script>
</body></html>`

// Worker-side stand-in for POST /writing/check. Text containing "bad502" gives
// a 502 with a request id, "hang" a timeout, anything else flags "teh".
function installMock() {
  globalThis.__prevFetch = globalThis.__prevFetch || globalThis.fetch
  globalThis.writingChecks = 0
  globalThis.fetch = async (url, options) => {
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
  await worker.evaluate(() => chrome.storage.local.set({ settings: { grammar: true, floatingIcon: true, debugOpenShadow: true } }))
  await context.route('https://fields.codeva-fixture.test/**', route => route.fulfill({ contentType: 'text/html', body: PAGE }))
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
  await page.locator('codeva-card-ui button.act.primary:visible', { hasText: 'Turn on checking' }).click()
  assert.equal(await worker.evaluate(() => chrome.storage.local.get('writingConsent').then(r => r.writingConsent)), true)
  // Reload so the remaining checks start from a clean, consented state.
  await page.reload()
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-codeva-fields'))

  // Underline, hover card and fix on one field. `scope` is a page or frame locator root.
  async function underlineAndFix(scope, field, typed, read, expected, shot) {
    await field.click()
    await field.fill(typed)
    const underline = scope.locator('codeva-field-ui .u:visible').first()
    await underline.waitFor({ timeout: 15000 })
    const box = await underline.boundingBox()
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

  // Sensitive fields are never wrapped or sent.
  await page.waitForTimeout(1500) // let the re-check after the last fix settle
  const before = await worker.evaluate(() => globalThis.writingChecks)
  const hosts = await page.locator('codeva-field-ui').count()
  await page.locator('#pw').click(); await page.locator('#pw').fill('teh secret value.')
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
  const opened = context.waitForEvent('page')
  await page.locator('codeva-card-ui button.act:visible', { hasText: 'Sign in' }).click()
  const signIn = await opened
  assert.match(signIn.url(), /\/auth\/login\?from=extension$/)
  await signIn.close()

  await page.close()
  await context.unroute('https://fields.codeva-fixture.test/**')
  await worker.evaluate(saved => chrome.storage.local.set(saved), Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== undefined)))
  return ['first-run consent gate blocks sending until granted', 'field underlines on textarea, input, contenteditable, iframe and shadow DOM', 'hover card and fix', 'sensitive fields skipped', '502 and timeout diagnostics', 'signed-out state and legacy website sign-in']
}
