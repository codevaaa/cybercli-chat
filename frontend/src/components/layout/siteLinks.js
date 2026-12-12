import { FOOTER_SECTIONS } from '@lib/constants'

export const groups = {
  Product: [['Codeva Chat','/chat'],['Codic desktop','/codic'],['Browser extension','/chrome-extension'],['Downloads','/downloads'],['All features','/features'],['Model catalog','/models'],['Council Mode','/council-mode'],['Agents','/agents'],['Voice chat','/voice-chat'],['Anonymous chat','/anonymous-chat']],
  Developers: [['API reference','/api-reference'],['Developer hub','/developers'],['CyberCoder CLI','/product'],['Playground','/playground'],['API keys','/api-keys'],['Providers','/providers'],['Editor extension','/docs/vscode-extension'],['System status','/status']],
  Resources: [['Documentation','/docs'],['Help center','/help'],['Changelog','/changelog'],['Blog','/blog'],['Research','/research'],['Trust center','/trust'],['About Codeva','/about'],['Contact','/contact']],
  Workspace: [['Chat','/chat'],['Codic account','/codic/account'],['Projects','/projects'],['Library','/library'],['Workflows','/workflows'],['Discover','/discover'],['Usage','/usage'],['Profile','/profile'],['Settings','/settings']]
}
export const directory=Array.from(new Map([
  ...FOOTER_SECTIONS.flatMap(g=>g.links.map(l=>[l.label,l.href])),
  ...Object.values(groups).flat(),['Pricing','/pricing'],['Affiliate program','/affiliate'],['Organization','/app/org'],['Voice settings','/voice-settings'],['GDPR','/gdpr'],['Responsible disclosure','/responsible-disclosure-policy']
].map(([name,url])=>[url,name])))
