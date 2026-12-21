// This worker runs inside a disposable VM. It accepts a small command vocabulary,
// never source code, selectors, filesystem paths or a user-supplied browser endpoint.
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

export function publicAddress(raw) {
  if (typeof raw !== 'string' || raw.length > 4096) return false
  try {
    const url=new URL(raw)
    return url.protocol==='https:' && !url.username && !url.password && !url.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) &&
      !/\.(localhost|local|internal|test|invalid|arpa|onion)$/i.test(url.hostname)
  } catch { return false }
}

export async function browserDriver(browser) {
  const context=await browser.newContext({
    viewport:{width:1120,height:700},acceptDownloads:false,serviceWorkers:'block',
    permissions:[],locale:'en-IN',
  })
  context.setDefaultTimeout(9000)
  await context.route('**/*',route=>{
    const req=route.request()
    if (!publicAddress(req.url()) || ['media','websocket'].includes(req.resourceType())) return route.abort()
    return route.continue()
  })
  await context.routeWebSocket('**/*',ws=>ws.close())
  const pages=new Map()
  context.on('page',page=>{
    page.on('dialog',dialog=>dialog.dismiss().catch(()=>{}))
    page.on('popup',popup=>popup.close().catch(()=>{}))
  })
  return async function perform({type,tab,url,x,y,text,key,delta}) {
    let page=pages.get(tab)
    if(type==='close'){
      pages.delete(tab)
      await page?.close()
      return {closed:true}
    }
    if(!page || page.isClosed()){
      if(pages.size>=6 && !page)throw Error('Tab limit')
      page=await context.newPage()
      pages.set(tab,page)
    }
    switch(type){
      case 'open':
        if(!publicAddress(url))throw Error('Invalid address')
        await page.goto(url,{waitUntil:'domcontentloaded'})
        break
      case 'link':{
        // Navigate to an ordinary, same-site anchor by its visible accessible name.
        // Never invoke a button, form, arbitrary selector or page-provided handler.
        const anchor=page.getByRole('link',{name:text,exact:true})
        if(await anchor.count()!==1 || !await anchor.isVisible())throw Error('Link not found')
        const target=await anchor.getAttribute('href')
        if(!target)throw Error('No address')
        const dest=new URL(target,page.url())
        if(!publicAddress(dest.href) || dest.origin!==new URL(page.url()).origin ||
          /delete|remove|logout|signout|confirm|purchase|checkout|unsubscribe/i.test(dest.href))throw Error('Take over required')
        await page.goto(dest.href,{waitUntil:'domcontentloaded'})
        break
      }
      case 'back': if(!await page.goBack({waitUntil:'domcontentloaded'}))throw Error('No prior page'); break
      case 'forward': if(!await page.goForward({waitUntil:'domcontentloaded'}))throw Error('No next page'); break
      case 'reload': await page.reload({waitUntil:'domcontentloaded'}); break
      case 'click': await page.mouse.click(x,y); break
      case 'scroll': await page.mouse.move(560,350); await page.mouse.wheel(0,delta); break
      case 'text': await page.keyboard.insertText(text); if(key)await page.keyboard.press(key); break
      case 'key': await page.keyboard.press(key); break
      case 'view': break
      default: throw Error('Unknown action')
    }
    if(type!=='view')await page.waitForTimeout(type==='click'||key==='Enter'?360:125)
    if(!publicAddress(page.url()))throw Error('Page unavailable')
    const image=await page.screenshot({type:'jpeg',quality:73,timeout:4000})
    return {image:image.toString('base64'),url:page.url().slice(0,4096),title:(await page.title()).slice(0,120)}
  }
}

async function run(){
  const {chromium}=await import('playwright-core')
  const {default:binary}=await import('@sparticuz/chromium')
  const instance=await chromium.launch({args:binary.args.filter(a=>!a.startsWith('--disable-web-security')&&!a.startsWith('--allow-running-insecure-content')),
    executablePath:await binary.executablePath(),headless:true})
  const drive=await browserDriver(instance)
  console.log('ready')
  for await(const line of createInterface({input:process.stdin})){
    try{console.log(JSON.stringify(await drive(JSON.parse(line))))}
    catch{console.log('{"failed":true}')}
  }
  await instance.close()
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)await run()
