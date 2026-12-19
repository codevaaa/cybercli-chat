// Opt-in check against the deployed web bundle. Use a disposable browser and
// substitute the identity provider before any OAuth request leaves the page.
// Only static site GETs and the one-use localhost ticket reach the network.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
const {chromium}=createRequire(new URL('../../codic/desktop/package.json',import.meta.url))('playwright')

export async function verifyGoogleReturn(target, api, token, user) {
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
    const cors={'access-control-allow-origin':site,'access-control-allow-headers':'*'}
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url())
      const json=body=>route.fulfill({json:body,headers:cors})
      if(url.hostname.endsWith('.supabase.co') && url.pathname==='/auth/v1/authorize'){
        assert.equal(url.searchParams.get('provider'),'google')
        callback=new URL(url.searchParams.get('redirect_to'))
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
        assert.equal(body.auth_code,'codic-simulated-code')
        assert.ok(createHash('sha256').update(body.code_verifier).digest('base64url')===pkce)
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
      if(url.href===receiver && req.method()==='POST'){
        assert.deepEqual(Object.keys(req.postDataJSON()),['ticket'])
        receipts++
        return route.continue()
      }
      if(url.origin===site && req.method()==='GET' && !url.pathname.startsWith('/api/'))return route.continue()
      return route.abort()
    })
    await page.goto(target.href+'&method=google',{waitUntil:'commit'})
    await page.getByText('Test provider').waitFor({timeout:20000})
    // Model the independently verified apex -> www HTTP redirect locally.
    callback.hostname='www.cybermindcli.info'
    await page.goto(callback.href,{waitUntil:'commit'})
    await page.getByRole('heading',{name:'Codic is connected'}).waitFor({timeout:25000})
    assert.deepEqual([exchanges,issued,receipts],[1,1,1])
    assert.equal(await page.getByText('Copy sign-in link').count(),0)
    console.log('Published web bundle, simulated Google, PKCE, local account API and desktop save receipt passed')
  } finally { await browser.close() }
}
