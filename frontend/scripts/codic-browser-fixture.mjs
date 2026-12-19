// Local browser test. Stub the identity service and capture the native dispatch without opening an installed app.
import tailwindcss from 'tailwindcss'
import config from '../tailwind.config.js'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const {chromium}=createRequire(new URL('../../codic/desktop/package.json',import.meta.url))('playwright')

export async function startBrowserFixture(api,token='demo-session'){
  if(api && !/^http:\/\/127\.0\.0\.1:\d+$/.test(api))throw Error('Expected a local fixture')
  process.env.VITE_API_URL='/api/v1'
  const root=fileURLToPath(new URL('../',import.meta.url))
  const content=config.content.map(pattern=>(root+pattern.slice(2)).replaceAll('\\','/'))
  const css={postcss:{plugins:[tailwindcss({...config,content})]}}
  const server=await createServer({root,css,server:{host:'127.0.0.1',port:0,proxy:api?{'/api/v1':api}:undefined}})
  await server.listen()
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  let browser
  try {
    browser=await chromium.launch({channel:process.platform==='win32'?'msedge':undefined})
  } catch(error) {
    await server.close()
    throw error
  }
  async function issue(target,{direct=false,relay=false}={}){
    const flow=target.pathname.split('/').at(-1)
    assert.ok(['login','signup','forgot-password'].includes(flow))
    const challenge=target.searchParams.get('challenge'),ticket='t'.repeat(43)
    assert.match(challenge,/^[A-Za-z0-9_-]{43}$/)
    const page=await browser.newPage({viewport:{width:390,height:860},reducedMotion:'reduce'})
    page.setDefaultTimeout(10000)
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(()=>localStorage.setItem('cookie-consent','{}'))
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(direct && url.href==='http://127.0.0.1:'+target.searchParams.get('port')+'/codic/auth/'+challenge){
        // Local Vite stands in for the production origin. Exercise the real
        // desktop listener, including waiting for its durable-storage receipt.
        assert.equal(route.request().method(),'POST')
        assert.deepEqual(Object.keys(route.request().postDataJSON()),['ticket'])
        const response=await route.fetch({headers:{origin:'https://www.cybermindcli.info','content-type':'application/json'},maxRedirects:0})
        assert.equal(response.status(),204)
        return route.fulfill({response,headers:{'access-control-allow-origin':origin}})
      }
      if(url.origin!==origin)return route.abort()
      if(url.pathname==='/src/lib/supabase.js')return route.fulfill({contentType:'application/javascript',body:`
        const session={user:{id:'demo-user'},access_token:${JSON.stringify(token)},refresh_token:'demo-refresh'}
        export const supabase={auth:{
          onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
          getSession:async()=>({data:{session:sessionStorage.verified?session:null}}),
          signInWithPassword:async()=>{sessionStorage.verified=1;return {data:{session}}},
          signUp:async({options})=>{sessionStorage.callback=options.emailRedirectTo;return {data:{session:null}}},
          resetPasswordForEmail:async(_,options)=>{sessionStorage.callback=options.redirectTo;return {}},
          updateUser:async()=>({data:{user:session.user}})
        }}
      `})
      if(url.pathname==='/src/pages/auth/AuthCallbackPage.jsx'){
        const response=await route.fetch()
        const source=await response.text()
        const body=source.replace('window.location.assign(callbackUrl)','sessionStorage.dispatch=callbackUrl')
        if(body===source)return route.abort()
        return route.fulfill({response,body})
      }
      if(url.pathname==='/api/v1/codic/auth-handoffs'){
        requests.push(route.request().postDataJSON())
        if(api)return route.continue()
        return route.fulfill({json:{ticket,expiresIn:120}})
      }
      if(api && (url.pathname==='/api/v1/auth/sync' || ['/api/v1/codic/auth-handoffs/relay','/api/v1/codic/auth-handoffs/status'].includes(url.pathname)))return route.continue()
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:{ready:true,banned:false}})
      return route.continue()
    })
    await page.goto(origin+target.pathname+target.search+(relay?target.hash:''))
    await page.locator('input[type=email]').first().fill('demo@example.test')
    const password='Example-Only-123!'
    if(flow==='signup'){
      await page.locator('#fullName').fill('Demo User')
      await page.locator('#confirmPassword').fill(password)
      await page.locator('#agree-checkbox').check({force:true})
    }
    if(flow!=='forgot-password')await page.locator('#password').fill(password)
    await page.locator('form button[type=submit]').first().click()
    if(flow!=='login'){
      await page.waitForFunction(()=>sessionStorage.callback)
      const link=await page.evaluate(()=>{sessionStorage.verified='1';return sessionStorage.callback})
      assert.equal(new URL(link).searchParams.get('challenge'),challenge)
      await page.goto(link)
      if(flow==='forgot-password'){
        for(const i of [0,1])await page.locator('form input[type=password]').nth(i).fill(password)
        await page.locator('form button[type=submit]').click()
        await page.locator('a[href^="/auth/login"]').first().click()
      }
    }
    if(relay){
      const confirm=page.getByRole('button',{name:'Connect this computer',exact:true})
      await confirm.waitFor()
      assert.ok((await page.locator('body').innerText()).includes(challenge.slice(0,8)))
      assert.equal(new URL(page.url()).hash,'')
      await confirm.click()
    }
    if(direct || relay){
      await page.getByRole('heading',{name:'Codic is connected'}).waitFor({timeout:20000})
      assert.equal(await page.evaluate(()=>sessionStorage.dispatch),undefined)
      assert.equal(await page.getByText('Copy sign-in link').count(),0)
      assert.deepEqual(requests,[{challenge,refreshToken:'demo-refresh'}])
      assert.deepEqual(errors,[])
      await page.close()
      return
    }
    await page.waitForFunction(()=>sessionStorage.dispatch)
    const dispatch=await page.evaluate(()=>sessionStorage.dispatch)
    assert.match(dispatch,/^codic:\/\/auth\/callback\?ticket=[A-Za-z0-9_-]{43}$/)
    if(!api)assert.equal(dispatch,'codic://auth/callback?ticket='+ticket)
    assert.deepEqual(requests,[{challenge,refreshToken:'demo-refresh'}])
    assert.deepEqual(errors,[])
    await page.close()
    return dispatch
  }
  return {issue,async close(){await browser.close();await server.close()}}
}
