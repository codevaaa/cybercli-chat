// Windows PowerShell may serialize errors as CLIXML even with exit 0.
export function commandOutput(raw:string) {
  if (!raw.includes('#< CLIXML') && !raw.includes('<Objs Version=')) return {text:raw,failed:false}
  let failed = false
  const entities:Record<string,string> = {lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"}
  const text = raw.replace(/(?:#< CLIXML\s*)?<Objs\b[^>]*>([\s\S]*?)(?:<\/Objs>|$)/g, (_,body:string) => {
    const records = []
    for (const m of body.matchAll(/<S S="(Error|Output|Warning|Information)">([^<]*)/g)) {
      if (m[1] === 'Error') failed = true
      records.push(m[2].replace(/&(lt|gt|amp|quot|apos);/g,(_,name:string)=>entities[name])
        .replace(/_x(000D|000A|0009)_/gi,(_,hex:string)=>String.fromCharCode(parseInt(hex,16))))
    }
    return records.join('').trim()
  })
  return {text:text.trim(),failed}
}
