export const plugins = [
  { id:'github', title:'GitHub', category:'Repositories', host:'api.github.com', example:'microsoft/vscode', description:'List recent open issues and pull requests from a public repository.' },
  { id:'gitlab', title:'GitLab', category:'Repositories', host:'gitlab.com', example:'gitlab-org/gitlab', description:'See the newest open issues in a public GitLab project.' },
  { id:'npm', title:'npm', category:'Packages', host:'registry.npmjs.org', example:'react', description:'Look up a JavaScript package and its latest release tag.' },
  { id:'pypi', title:'PyPI', category:'Packages', host:'pypi.org', example:'requests', description:'Read the current version and summary of a Python package.' },
  { id:'crates', title:'crates.io', category:'Packages', host:'crates.io', example:'serde', description:'Find the latest published version of a Rust crate.' },
  { id:'rubygems', title:'RubyGems', category:'Packages', host:'rubygems.org', example:'rails', description:'Get the version and description of a Ruby gem.' },
] as const

export type Plugin = typeof plugins[number]
export type PluginResult = { query: string; entries: string[] }
