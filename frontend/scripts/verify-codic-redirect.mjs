import {startBrowserFixture} from './codic-browser-fixture.mjs'
const browser=await startBrowserFixture()
try{
  for(const flow of ['login','signup','forgot-password']){
    await browser.issue(new URL('https://example.test/auth/'+flow+'?redirect=codic&challenge='+'k'.repeat(43)))
    console.log(flow,'passed')
  }
}finally{
  await browser.close()
}
