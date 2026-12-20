import {expect,it} from 'vitest'
import {browserIntent} from './browserIntent'
import {commandOutput} from './commandOutput'

it.each(['could you plz open the web insdie you and serch for syaahii.in','syaahii.in ko browser mai kholo','/browse syaahii.in','open https://syaahii.in'])('opens %s in the app',text=>{
  expect(browserIntent(text)).toEqual({url:'https://syaahii.in/'})
})
it('keeps ordinary coding prompts in chat',()=>{
  for (const text of ['open package.json','explain example.org','open src/App.tsx','open a file','visit example.org and change the code','open foo.com\nanother instruction']) expect(browserIntent(text)).toBeNull()
  expect(browserIntent('/search react hooks')).toEqual({url:'https://www.google.com/search?q=react%20hooks'})
})
it.each(['javascript:alert(1)','file:///c:','https://user:pass@example.com','https://127.1','https://[::1]','localhost','a.local',''])('rejects invalid destination %s',arg=>{
  expect(browserIntent(('/browse '+arg).trim())).toHaveProperty('error')
})
it('formats PowerShell failures without changing ordinary text',()=>{
  expect(commandOutput('exit 0\n#< CLIXML\n<Objs Version="1"><S S="Error">Unknown &lt;command&gt;_x000D__x000A_</S><S S="Error">2&gt;&amp;1</S></Objs>')).toEqual({text:'exit 0\nUnknown <command>\r\n2>&1',failed:true})
  expect(commandOutput('Example &amp; Error')).toEqual({text:'Example &amp; Error',failed:false})
})
