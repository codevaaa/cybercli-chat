export const naradUrl = 'https://www.cybermindcli.info/narad'

export function naradMicRequest(target:string, request:{
  isMainFrame:boolean; requestingUrl:string; mediaTypes?:string[]
}) {
  return target===naradUrl && request.requestingUrl===target && request.isMainFrame &&
    request.mediaTypes?.length===1 && request.mediaTypes[0]==='audio'
}
