// Opt-in check against the deployed web bundle. Use a disposable browser and
// substitute the identity provider before any OAuth request leaves the page.
// Only static site GETs and the one-use localhost ticket reach the network.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const {chromium}=createRequire(new URL('../../codic/desktop/package.json',import.meta.url))('playwright')

export async function verifyGoogleReturn(target, api, token, user, relay=false) {
  const email = process.argv.includes('--email')
  const site='https://www.cybermindcli.info'
  assert.equal(target.origin,site)
  assert.match(api,/^http:\/\/127\.0\.0\.1:\d+$/)
  const challenge=target.searchParams.get('challenge'),port=target.searchParams.get('port')
  assert.match(challenge,/^[A-Za-z0-9_-]{43}$/)
  assert.match(port,/^[1-9]\d{3,4}$/)
  const receiver='http://127.0.0.1:'+port+'/codic/auth/'+challenge
  const browser=await chromium.launch({channel:process.platform==='win32'?'chrome':undefined})
  try {
    const context=await browser.newContext({serviceWorkers:'block'})
    await context.grantPermissions(['local-network-access'],{origin:site})
    const page=await context.newPage()
    await page.addInitScript(()=>localStorage.setItem('cookie-consent','{}'))
    let callback,pkce,exchanges=0,issued=0,receipts=0
    let receiptStatus=0,relayed=0
    page.on('requestfailed',request=>{
      if(request.url()===receiver) console.log('Local request failure',request.method(),request.failure()?.errorText)
    })
    page.on('console',entry=>{
      if(entry.type()==='error' && entry.text().includes('127.0.0.1')) console.log('Loopback error class',entry.text().match(/CORS|private network|local network|net::ERR_\w+|mixed content|Content Security Policy/ig))
    })
    page.on('response',response=>{
      if (response.url()===receiver && response.request().method()==='POST') receiptStatus=response.status()
    })
    const cors={'access-control-allow-origin':site,'access-control-allow-headers':'*'}
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      const json=body=>route.fulfill({json:body,headers:cors})
      if(url.hostname.endsWith('.supabase.co') && url.pathname==='/auth/v1/authorize'){
        assert.ok(!email)
        assert.equal(url.searchParams.get('provider'),'google')
        callback=new URL(url.searchParams.get('redirect_to'))
        assert.equal(callback.hash,'')
        assert.equal(url.href.includes('codic_relay'),false)
        assert.equal(callback.origin,'https://cybermindcli.info')
        assert.equal(callback.pathname,'/auth/callback')
        assert.equal(callback.searchParams.get('challenge'),challenge)
        assert.equal(callback.searchParams.get('port'),port)
        pkce=url.searchParams.get('code_challenge')
        callback.searchParams.set('code','codic-simulated-code')
        return route.fulfill({status:200,contentType:'text/html',body:'<h1>Test provider</h1>'})
      }
      if(url.hostname.endsWith('.supabase.co') && url.pathname==='/auth/v1/token'){
        const body=req.postDataJSON()
        if(email) {
          assert.equal(url.searchParams.get('grant_type'),'password')
          assert.equal(body.email,user.email)
          assert.ok(body.password)
        } else {
          assert.equal(body.auth_code,'codic-simulated-code')
          assert.ok(createHash('sha256').update(body.code_verifier).digest('base64url')===pkce)
        }
        exchanges++
        return json({user,token_type:'bearer',access_token:token,refresh_token:'demo-refresh',expires_in:3600})
      }
      if(url.hostname.endsWith('.supabase.co') && url.pathname==='/auth/v1/user')return json(user)
      if(url.pathname==='/api/v1/auth/health')return json({ready:true})
      if(['/api/v1/auth/sync','/api/v1/codic/auth-handoffs'].includes(url.pathname) && req.method()==='POST'){
        assert.ok(req.headers().authorization==='Bearer '+token)
        if(url.pathname.endsWith('/auth-handoffs'))issued++
        const result=await context.request.post(api+url.pathname,{headers:{authorization:'Bearer '+token},data:req.postDataJSON(),maxRedirects:0})
        assert.ok(result.ok())
        return json(await result.json())
      }
      if(['/api/v1/codic/auth-handoffs/relay','/api/v1/codic/auth-handoffs/status'].includes(url.pathname) && req.method()==='POST'){
        assert.equal(req.headers().authorization,undefined)
        if(url.pathname.endsWith('/relay'))relayed++
        const result=await context.request.post(api+url.pathname,{data:req.postDataJSON(),maxRedirects:0})
        return route.fulfill({response:result,headers:cors})
      }
      if(url.href===receiver && req.method()==='POST'){
        assert.deepEqual(Object.keys(req.postDataJSON()),['ticket'])
        receipts++
        if(relay)return route.abort('blockedbyclient')
        return route.continue()
      }
      if(url.origin===site && req.method()==='GET' && !url.pathname.startsWith('/api/'))return route.continue()
      return route.abort()
    })
    if(!email) target.searchParams.set('method','google')
    await page.goto(target.href,{waitUntil:'commit'})
    if(email) {
      await page.locator('input[type=email]').first().fill(user.email)
      await page.locator('#password').fill('Local-Test-Only-123!')
      await page.locator('form button[type=submit]').first().click()
    } else {
      await page.getByText('Test provider').waitFor({timeout:20000})
      // Model the independently verified apex -> www HTTP redirect locally.
      callback.hostname='www.cybermindcli.info'
      await page.goto(callback.href,{waitUntil:'commit'})
    }
    if(relay) {
      const confirm=page.getByRole('button',{name:'Connect this computer',exact:true})
      await confirm.waitFor({timeout:20000})
      assert.equal(relayed,0)
      assert.ok((await page.locator('body').innerText()).includes(challenge.slice(0,8)))
      await confirm.click()
    }
    await page.getByRole('heading',{name:'Codic is connected'}).waitFor({timeout:25000}).catch(async error=>{
      const state=await page.evaluate(()=>({
        manual:document.body.innerText.includes('Copy sign-in link'),
        missingProof:document.body.innerText.includes('original sign-in request'),
        interrupted:document.body.innerText.includes('Sign-in interrupted'),
        pending:document.body.innerText.includes('Codic received the request'),
        connected:document.body.innerText.includes('Codic is connected'),
      })).catch(()=>null)
      console.log('Browser receipt diagnostics',{exchanges,issued,receipts,receiptStatus,state})
      throw error
    })
    assert.deepEqual([exchanges,issued,receipts],[1,1,1])
    assert.equal(relayed,Number(relay))
    assert.equal(await page.getByText('Copy sign-in link').count(),0)
    console.log('Published web bundle,',email?'simulated email':'simulated Google with PKCE','and local desktop save receipt passed')
  } finally { await browser.close() }
}
