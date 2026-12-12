export const MAX_CONTEXT_FILES = 8
export const MAX_CONTEXT_FILE_BYTES = 64 * 1024
export const MAX_CONTEXT_TOTAL_BYTES = 140 * 1024

const allowedExtensions = new Set([
  '.bash', '.c', '.cc', '.cfg', '.cjs', '.cpp', '.cs', '.css', '.csv', '.go', '.graphql', '.h', '.hh', '.hpp', '.htm', '.html', '.ini', '.java', '.js', '.json', '.jsx', '.kt', '.less', '.md', '.mdx', '.mjs', '.php', '.ps1', '.py', '.rb', '.rs', '.sass', '.scala', '.scss', '.sh', '.sql', '.svelte', '.swift', '.toml', '.ts', '.tsx', '.txt', '.vue', '.xml', '.yaml', '.yml', '.zsh',
])
const allowedExtensionlessNames = new Set(['dockerfile', 'makefile', 'justfile', 'cmakelists.txt', '.gitignore', '.gitattributes', '.editorconfig'])
const blockedSecretName = /(^|[\\/])(?:\.env(?:\..*)?|id_(?:rsa|ed25519)|[^\\/]*(?:secret|credential|private[-_]?key)[^\\/]*)$/i
const blockedSecretExtension = new Set(['.key', '.pem', '.p12', '.pfx', '.jks'])

export function isAllowedTextPath(filePath: string): boolean {
  const base = filePath.split(/[\\/]/).pop() ?? ''
  const extension = base.lastIndexOf('.') > 0 ? base.slice(base.lastIndexOf('.')).toLowerCase() : ''
  if (blockedSecretName.test(filePath) || blockedSecretExtension.has(extension)) return false
  return extension ? allowedExtensions.has(extension) : allowedExtensionlessNames.has(base.toLowerCase())
}
