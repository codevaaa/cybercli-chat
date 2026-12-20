// Match standalone user instructions only. Never run this on model output or page text.
export function browserIntent(text:string):{url:string}|{error:string}|null {
  const cmd = /^\/(browse|search)(?:\s+(.+))?$/i.exec(text)
  const invalid = {error:'Enter a public HTTPS address after /browse, or use /search with a short query.'}
  if (/[\r\n]/.test(text) || text.length > 2048) return cmd ? invalid : null
  const instruction = text.replace(/^(?:(?:can you|could you|would you|please|plz|pls|kindly|aap|ap)\s+)+/i,'')
    .replace(/^open (?:the )?(?:web|browser) (?:(?:inside|insdie) (?:you|codic) )?(?:and )?/i,'')
  const natural = /^(?:open|visit|browse|navigate to|go to|search(?: for)?|serch(?: for)?)\s+(\S+?)(?: in (?:the )?(?:browser|codic))?[.!?]?$/i.exec(instruction)
    ?? /^(\S+)\s+(?:ko )?(?:(?:browser|codic) (?:me|mai|mein) )?(?:open karo|kholo|khol do)[.!?]?$/i.exec(text)
  const arg = (cmd?.[2] || natural?.[1] || '').trim()
  if (!cmd && !arg.includes('.')) return null
  if (!arg || /[\\\u0000-\u001f]/.test(arg)) return invalid
  if (cmd?.[1].toLowerCase() === 'search') {
    if (arg.length > 400 || /:\/\/[^/]*@/.test(arg)) return invalid
    return {url:'https://www.google.com/search?q=' + encodeURIComponent(arg)}
  }
  if (!cmd && !/^https:\/\//i.test(arg) && /\.(?:js|tsx?|jsx|json|css|md|html|py|rs|txt|log|env|exe|sh|go|java|pdf|png|jpg|yml|yaml)$/i.test(arg)) return null
  try {
    if (/\s/.test(arg) || (/^[a-z][a-z\d+.-]*:/i.test(arg) && !/^https:\/\//i.test(arg))) return invalid
    const url = new URL(/^https:\/\//i.test(arg) ? arg : 'https://' + arg)
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,63}$/i.test(url.hostname) ||
        /\.(?:local|localhost|internal|lan)$/i.test(url.hostname)) return invalid
    return {url:url.href}
  } catch { return invalid }
}
