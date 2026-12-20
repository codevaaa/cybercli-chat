export type McpServer = { id:string; url:string; enabled:boolean; authenticated:boolean }
export type McpTool = { name:string; description:string; schema:string }
export type McpCommand =
  | { type:'list' }
  | { type:'add'; id:string; url:string; token:string }
  | { type:'toggle'; id:string; enabled:boolean }
  | { type:'remove'|'tools'|'cancel'; id:string }
  | { type:'call'; id:string; tool:string; args:string }
export type McpResult = { servers:McpServer[]; tools?:McpTool[]; output?:string; failed?:boolean }
