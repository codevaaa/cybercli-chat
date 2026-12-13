import Publication from './Publication'
import SEOHead from '@components/seo/SEOHead'

const LAST_UPDATED = 'May 20, 2026'

const SECTIONS = [
  {
    id: 'prohibited-uses',
    title: '1. Prohibited Uses',
    content: `You may not use Codeva for any purpose that is unlawful, harmful, or violates this Acceptable Use Policy. Specifically, you agree not to use the platform to:

• Engage in, facilitate, or promote illegal activities, including but not limited to human trafficking, illegal drug trade, child exploitation, and cybercrime.
• Generate or distribute malicious software, including ransomware, keyloggers, viruses, or exploit scripts designed to compromise computer systems.
• Impersonate individuals, organizations, or governmental bodies to conduct phishing attacks, identity theft, or financial fraud.
• Conduct unauthorized penetration testing or vulnerability scanning on third-party networks without explicit legal authorization.`,
  },
  {
    id: 'content-standards',
    title: '2. Content Standards',
    content: `Any content you input into the platform, or generate through our custom AI models, must conform to high safety and ethical standards. You are prohibited from generating:

• Content that incites violence, promotes hate speech, or harasses and doxxes individuals.
• Sexually explicit content, pornography, or material promoting non-consensual sexual content.
• Misinformation or disinformation campaigns intended to mislead the public, disrupt democratic processes, or damage reputations.
• Content violating intellectual property, copyright, trademark, or patent rights of other individuals or companies.`,
  },
  {
    id: 'api-abuse',
    title: '3. API & System Abuse',
    content: `To ensure high availability and fair access for all users, we enforce strict controls on system usage. The following behaviors are prohibited:

• Bypassing rate limiters, security sandboxes, or prompt-injection guards through adversarial input construction.
• Scraping, reverse engineering, or extracting model weights or proprietary backend endpoints without authorization.
• Deploying automated bots, scripts, or spiders to register accounts, run chats, or crawl Codeva assets in bulk.
• Attempting to disrupt, overload, or compromise the availability of the AI gateway cluster or database layers.`,
  },
  {
    id: 'monitoring-enforcement',
    title: '4. Enforcement & Monitoring',
    content: `We monitor system usage patterns for abuse and security verification purposes. If we determine that you have violated these policies:

• We reserve the right to suspend or terminate your account immediately without prior warning or refund.
• We may redact, filter, or block inputs and outputs that trigger safety classifiers.
• We will cooperate with law enforcement and reporting authorities if we detect illegal activities or credible threats of violence.`,
  },
  {
    id: 'reporting',
    title: '5. Reporting Abuse',
    content: `We rely on our community to maintain a secure and productive environment. If you encounter any generated content or user activity that violates these terms:

• Send a detailed report to **cybermindcli@cybermindcli.com** including prompt references or thread identifiers.
• Our safety team reviews all incident tickets within 24 hours and takes appropriate administrative action.`,
  },
]

export default function AcceptableUsePage() {
  return <>
    <SEOHead
        title="Acceptable Use Policy"
        description="Codeva acceptable use policy. Guidelines for responsible AI usage, prohibited activities, and reporting violations."
        path="/acceptable-use"
        keywords={['acceptable use', 'AI policy', 'usage guidelines', 'Codeva', 'responsible AI']}
      />
    <Publication title="Acceptable Use Policy" category="Legal &amp; policies" sections={SECTIONS}
      updated={<>Updated {LAST_UPDATED} · Effective immediately</>}
      note={<p>Last updated: {LAST_UPDATED}. Contact <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline">cybermindcli@cybermindcli.com</a> for policy inquiries or to report violations.</p>}>
      This Acceptable Use Policy outlines the rules and standards governing your use of Codeva and our AI model gateway. By accessing our services, you commit to respecting these boundaries.
    </Publication>
  </>
}
