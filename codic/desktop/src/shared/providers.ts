export type EndpointModel = { id:string; context:number }
export type Endpoint = {
  syncUsage?: boolean
  id:string; name:string; baseURL:string; accent:string; enabled:boolean
  models:EndpointModel[]; hasKey:boolean; discover:boolean
}
export type ProviderInput = {
  syncUsage?: boolean
  id:string; name:string; baseURL:string; accent:string; models:string; apiKey?:string; editing?:boolean
}
export const modelSlug = (instance:string, model:string) => 'endpoint:'+instance+':'+model
export const isEndpoint = (slug?:string|null) => !!slug?.startsWith('endpoint:')

export function parseModels(input:string):EndpointModel[] {
  if (!input.trim()) return []
  const ids = new Set<string>()
  const models = input.split(',').map(entry=>{
    const [id,limit,...extra] = entry.trim().split('=')
    if (!/^[a-zA-Z0-9_.-][a-zA-Z0-9_./:+@-]{0,159}$/.test(id) || extra.length) throw new Error('Enter model IDs separated by commas, for example model-a, model-b=128000.')
    if (ids.has(id)) throw new Error('Remove the duplicate model ID.')
    ids.add(id)
    if (limit!==undefined && (!/^\d+$/.test(limit) || Number(limit)<512 || Number(limit)>10000000)) throw new Error('Choose a context size from 512 to 10,000,000 tokens.')
    return {id,context:limit===undefined ? 128000 : Number(limit)}
  })
  if(models.length>250) throw new Error('Choose up to 250 models.')
  return models
}
