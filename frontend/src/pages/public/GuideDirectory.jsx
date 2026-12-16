import { Link } from 'react-router-dom'

const guides = [
  {
    title: 'Terms of Service', label: 'Service terms', path: '/terms-of-service',
    focus: 'Across the Codeva suite',
    tip: 'When you move from chat to Codic, check which workspace is open and what the assistant can change. Use separate credentials for your account and for an app that calls the API.',
    links: ['description', 'accounts', 'intellectual-property'],
  },
  {
    title: 'Consumer Terms of Service', label: 'Personal use', path: '/legal/consumer-terms',
    focus: 'Before sharing a chat or a file',
    tip: 'Check that you have permission to share the original material. Remove names, credentials and private links from examples. Review generated answers before using them outside your conversation.',
    links: ['using-services', 'user-content', 'fees-payment'],
  },
  {
    title: 'Commercial Terms of Service', label: 'Business use', path: '/legal/commercial-terms',
    focus: 'Connecting an application',
    tip: 'Give each deployment its own API key and keep it on the server. Check usage when adding a new model or increasing traffic. If you need a service commitment, compare the terms below with your signed agreement.',
    links: ['api-access', 'sla-availability', 'confidentiality'],
  },
  {
    title: 'Privacy Policy', label: 'Privacy', path: '/privacy-policy',
    focus: 'Follow a request',
    tip: 'Consider everything a request includes, from your words to an attached document, selected code or a voice transcript. When you choose a custom endpoint, review that provider’s data policy before sharing sensitive material.',
    links: ['data-collected', 'data-sharing', 'data-retention'],
  },
  {
    title: 'Cookie Policy', label: 'Cookies', path: '/cookie-policy',
    focus: 'Using a shared browser',
    tip: 'Sign out before leaving the device. Browser preferences and sign-in data can persist across visits. If you clear site data, you may need to sign in again. Manage account data separately from browser storage.',
    links: ['how-we-use', 'managing-cookies', 'third-party'],
  },
  {
    title: 'GDPR Notice', label: 'GDPR', path: '/gdpr',
    focus: 'Preparing a privacy request',
    tip: 'Specify the product, account email and approximate dates so support can locate the records. Describe the action you want to take. Leave out your password, API keys and any unrelated personal information.',
    links: ['controller-details', 'rights', 'dpa-contacts'],
  },
  {
    title: 'Acceptable Use Policy', label: 'Acceptable use', path: '/legal/aup',
    focus: 'Running automated workflows',
    tip: 'Limit an agent to the files and accounts it needs. Review external actions before they run. If a workflow reaches a usage limit, pause the job and check the reset information before resuming.',
    links: ['prohibited-uses', 'api-abuse', 'reporting'],
  },
  {
    title: 'Responsible Disclosure Policy', label: 'Disclosure', path: '/responsible-disclosure-policy',
    focus: 'Sending a private report',
    tip: 'Identify the product, version and time of the incident. Describe the impact and redact sensitive details from screenshots or logs. Use the reporting channel below for confidential information.',
    links: ['scope', 'reporting', 'response-commitment'],
  },
  {
    title: 'Trust Center', label: 'Trust center', path: '/trust',
    focus: 'Evaluating a deployment',
    tip: 'Document the models your team uses, where requests go and who can access the resulting data. Compare your requirements with the controls described here and check the status page for current service conditions.',
    links: ['security-architecture', 'uptime-failover', 'compliance-roadmap'],
  },
]

export default function GuideDirectory({ title, sections }) {
  const guide = guides.find(item => item.title === title)
  if (!guide) return null
  return <div className="policy-hub">
    <nav aria-label="Legal and trust library">
      {guides.map(item => <Link key={item.path} to={item.path} aria-current={item === guide ? 'page' : undefined}>{item.label}</Link>)}
    </nav>
    <div className="policy-tip">
      <div>
        <small>Reader’s guide</small>
        <h2>{guide.focus}</h2>
        <p>{guide.tip}</p>
      </div>
      <div>{guide.links.map(id => {
        const section = sections.find(s => s.id === id)
        return section && <a key={id} href={'#'+id}>{section.title}<span aria-hidden="true">↘</span></a>
      })}</div>
    </div>
  </div>
}
