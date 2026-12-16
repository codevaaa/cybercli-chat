import Publication from './Publication'
import SEOHead from '@components/seo/SEOHead'

const LAST_UPDATED = 'May 20, 2026'

const SECTIONS = [
  {
    id: 'security-architecture',
    title: '1. Security Architecture',
    content: `Codeva is designed with deep security principles at its core. Our full-stack platform implements the following protective measures:

• **Authentication Security**: Managed by Supabase Auth utilizing standard JSON Web Tokens (JWT) with secure bcrypt password hashing.
• **Database Isolation**: PostgreSQL tables leverage Supabase Row-Level Security (RLS) policies, verifying that users only query their own records.
• **Field-Level Encryption**: Sensitive user data in MongoDB (such as API keys, custom system prompts, and workspace variables) is encrypted at the field level using AES-256 before disk write.
• **TLS 1.3 Transmission**: All data in transit between users, our servers, and third-party AI gateways is fully encrypted.`,
  },
  {
    id: 'uptime-failover',
    title: '2. Uptime & Failover',
    content: `We maintain high availability for our AI compute gateway:

• **Multi-Provider Fallback**: Our intelligent routing gateway links to 8+ free and premium AI providers. If one provider experiences degradation, we fail over automatically.
• **Uptime Monitoring**: We target a 99.9% availability index on our edge compute orchestration engines.
• **Edge Geo-Distribution**: Distributed cache nodes ensure minimal response latencies.`,
  },
  {
    id: 'data-privacy',
    title: '3. Data Privacy & Isolation',
    content: `We believe your data belongs strictly to you:

• **No Model Training**: We do not use your chat conversations, documents, or terminal command histories to train underlying models.
• **Sandboxed execution**: Code execution features and terminal actions are run in secure sandbox instances.
• **Instant Data Deletion**: Deleting your account Purges all MongoDB database records, Supabase user entries, and usage histories within 24 hours.`,
  },
  {
    id: 'compliance-roadmap',
    title: '4. Compliance Roadmap',
    content: `We align our operations with global regulatory frameworks:

• **GDPR/UK GDPR**: Fully compliant with data minimization, portability (JSON exports), and Article 17 deletion rights.
• **CCPA/CPRA**: We do not sell or share user data with advertising networks.
• **SOC2 Alignment**: We are currently building our controls framework toward SOC2 Type 1 audits in Q3 2026 and Type 2 compliance in early 2027.`,
  },
  {
    id: 'vulnerability-management',
    title: '5. Vulnerability Management',
    content: `We maintain continuous safety checks on our codebase:

• **Automated Scanning**: New code integrations are automatically scanned for static analysis vulnerabilities.
• **Dependency Audits**: We run weekly Snyk scans to catch package vulnerabilities.
• **Responsible Disclosure**: We collaborate with security researchers under our safe harbor disclosure policy.`,
  },
]

export default function TrustCenterPage() {
  return <>
    <SEOHead
        title="Trust Center & Security Portal"
        description="Codeva Trust Center. Read about our security protocols, database field encryption, uptime failovers, compliance roadmap, and vulnerability fixes."
        path="/trust"
        keywords={['Trust Center', 'security architecture', 'SLA uptime', 'GDPR compliance', 'SOC2 roadmap', 'Codeva security']}
      />
    <Publication title="Trust Center" category="Security" sections={SECTIONS}
      updated={<>Updated {LAST_UPDATED}</>}
      note={<p>This trust portal was last updated on {LAST_UPDATED}. For direct inquiries regarding security posture, pen-testing reports, or audits, email <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline">cybermindcli@cybermindcli.com</a>.</p>}>
      Welcome to the Codeva Trust Center. We are dedicated to providing a secure, reliable, and transparent platform for artificial intelligence operations. Explore details on our database encryption, uptime SLA failovers, and compliance standards. For custom auditing requests, email us at <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline font-semibold">cybermindcli@cybermindcli.com</a>.
    </Publication>
  </>
}
