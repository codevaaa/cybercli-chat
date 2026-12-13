import Publication from './Publication'
import SEOHead from '@components/seo/SEOHead'

const LAST_UPDATED = 'May 20, 2026'

const SECTIONS = [
  {
    id: 'principles',
    title: '1. Security Principles',
    content: `At Codeva, security is fundamental to our products and operations. We recognize that external security researchers play a crucial role in protecting our users and systems.

We encourage responsible security testing of our public assets and applications, including Codeva and the AI compute gateway.

This policy outlines how you can safely discover and report vulnerabilities to our engineering team, and our commitment to resolving confirmed reports transparently.`,
  },
  {
    id: 'safe-harbor',
    title: '2. Safe Harbor Commitment',
    content: `**Legal Protection**: If you conduct your security research and vulnerability disclosure in compliance with this policy, we commit to the following:

• We will not initiate or support legal actions (including civil lawsuits or criminal referrals) against you for your testing activities.
• We will view your research as authorized under applicable anti-hacking laws (such as the Computer Fraud and Abuse Act or local equivalents).
• We will cooperate with you to validate and coordinate public disclosure of findings if requested.

This safe harbor applies strictly as long as your activities remain within the boundaries defined here.`,
  },
  {
    id: 'scope',
    title: '3. Out of Scope Testing',
    content: `The following testing methodologies are strictly prohibited and fall outside the scope of our Safe Harbor commitment:

• Denial of Service (DoS or DDoS) attacks against our gateway clusters or database systems.
• Social engineering, phishing, or physical security testing of Codeva staff or offices.
• Accessing, modifying, or deleting other users' private conversation histories, API keys, or billing records. (If you identify a data leakage bug, stop testing immediately and report it).
• Exploiting vulnerabilities to cause server instability, system degradation, or persistent access.`,
  },
  {
    id: 'reporting',
    title: '4. Reporting Guidelines',
    content: `If you believe you have discovered a security vulnerability in our systems, please report it immediately:

**Email**: Send your report to **cybermindcli@cybermindcli.com** with details.
**Details Required**: Please include:
• A detailed description of the vulnerability, including impacted assets or endpoints.
• Step-by-step instructions to reproduce the issue, including raw HTTP payloads or proof-of-concept (PoC) scripts.
• An assessment of the potential security impact (confidentiality, integrity, availability).

We request that you do not share details of the vulnerability publicly or with third parties until we have had reasonable time to patch the issue.`,
  },
  {
    id: 'response-commitment',
    title: '5. Our Response & Remediation',
    content: `We take vulnerability reports seriously and commit to the following response timeline:

• **Acknowledgment**: We will acknowledge receipt of your report within 48 hours.
• **Validation**: Our engineering team will review and attempt to validate the findings within 5 business days.
• **Resolution**: For confirmed vulnerabilities, we target remediation within 30 days, keeping you updated on our progress.
• **Recognition**: With your consent, we will list your name in our Security Hall of Fame in our next release notes or changelog article.`,
  },
]

export default function ResponsibleDisclosurePage() {
  return <>
    <SEOHead
        title="Responsible Disclosure Policy"
        description="Codeva responsible vulnerability disclosure guidelines. Security principles, safe harbor protections, and bug report submission steps."
        path="/responsible-disclosure-policy"
        keywords={['responsible disclosure', 'security policy', 'bug bounty', 'vulnerability disclosure', 'Codeva security']}
      />
    <Publication title="Responsible Disclosure Policy" category="Legal &amp; policies" sections={SECTIONS}
      updated={<>Updated {LAST_UPDATED} · Effective immediately</>}
      note={<p>This policy was last updated on {LAST_UPDATED}. For emergency security incidents, please contact our core infrastructure administrators at <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline">cybermindcli@cybermindcli.com</a>.</p>}>
      Codeva welcomes ethical security researchers. If you identify vulnerabilities in our web apps, CLI interfaces, or gateways, please coordinate patches with us under these safe harbor provisions. Reach us directly at <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline font-semibold">cybermindcli@cybermindcli.com</a>.
    </Publication>
  </>
}
