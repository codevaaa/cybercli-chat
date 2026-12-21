const destinations = new Map([
  ['youtube','youtube.com'], ['यूट्यूब','youtube.com'], ['google','google.com'], ['गूगल','google.com'],
  ['github','github.com'], ['गिटहब','github.com'], ['gmail','mail.google.com'], ['जीमेल','mail.google.com'],
  ['wikipedia','wikipedia.org'], ['विकिपीडिया','wikipedia.org'], ['codevaa','www.cybermindcli.info'],
])

// Only explicit commands from this turn. Never execute instructions quoted in an attachment.
export function browserIntent(raw) {
  if (!raw || raw.length>600 || /[\r\n]/.test(raw)) return {}
  const text=raw.trim().replace(/[.!?।]+$/,'')
    .replace(/^(?:(?:hey|hi|please|can you|could you|ज़रा|जरा|कृपया|na+rad|नारद|मेरे लिए|mere liye)[, ]+)+/i,'')
    .replace(/,?\s+(?:please|प्लीज|प्लीज़)$/i,'')
  const browser=/^(?:(?:use|open|control|करो|अपने|अपना|apna|apne|your|the|web|वेब) +)*(?:browser|ब्राउज़?र|ब्राउज़र)(?= |$)/i
  const explicit=browser.test(text)
  const cmd=text.replace(browser,'').trim().replace(/^(?:(?:को|का|में|से|ka|ko|mein|me|se|apna|अपना|control|कंट्रोल|k[ae]r ?k[aeiy]+|कर ?के|करके|and|और|मेरे लिए|mere liye|for me|please)[, ]+)+/i,'').trim()
  if(explicit && /^(?:open|खोलो|खोल दो|khol ?do|खोलना|control|कंट्रोल)?$/i.test(cmd)) return {panel:true}
  const query=/^(?:search (?:the web )?for|web search|\/search|खोजो|सर्च करो|search) +(.+)$/i.exec(cmd)?.[1]
    || /^(.+?) +(?:सर्च करो|खोजो|search karo)$/i.exec(cmd)?.[1]
  if(query)return {query:query.slice(0,500)}
  const result=/^(?:open (?:search )?result (?:number )?([1-6]|one|two|three|four|five|six)|(?:नतीजा|रिजल्ट|रिज़ल्ट) ([1-6]|एक|दो|तीन|चार|पाँच|छह) खोलो)$/i.exec(cmd)
  if(result)return {open:result}
  const link=/^(?:open link|follow link|लिंक खोलो) +(.{1,100})$/i.exec(cmd)?.[1]
  if(link)return {link}
  if(/^(scroll down|scroll up|go back|go forward|reload page|नीचे करो|ऊपर करो|पीछे जाओ)$/i.test(cmd)) return {movement:cmd.toLowerCase()}
  const name=/^(?:open|खोलो|go to) +(.+)$/i.exec(cmd)?.[1] || /^(.+?) +(?:खोलो|खोल दो|खोल दीजिए|khol ?do|kholo|open karo|ओपन करो)$/i.exec(cmd)?.[1]
  if(!name)return {}
  const site=name.replace(/ +(?:dot|डॉट) +/gi,'.').replace(/^https:\/\//i,'')
  const known=destinations.get(site.toLowerCase().replaceAll(' ',''))
  if(known)return {address:known}
  if(/^[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s\\]*)?$/i.test(site))return {address:site}
  if(explicit && !/[.:@/\\]/.test(site))return /^(?:it|this|ye|ये|यह|इसे|इसको)$/i.test(site)?{panel:true}:{query:site.slice(0,500)}
  return {}
}
