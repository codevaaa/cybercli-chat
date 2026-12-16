import Publication from './Publication'
import SEOHead from '@components/seo/SEOHead'

const LAST_UPDATED = 'May 20, 2026'

const SECTIONS = [
  {
    id: 'introduction',
    title: '1. Introduction',
    content: `These Consumer Terms of Service ("Terms") govern your access to and use of Codeva ("the Service") as an individual consumer. The Service is operated by Codeva ("we," "us," or "our").

By creating an account or using the Service, you agree to be bound by these Terms. If you do not agree to these Terms, you may not access or use the Service. These Terms constitute a legally binding agreement between you and Codeva.

Please read these Terms carefully before using the Service. They contain important information about your legal rights, remedies, and obligations, including limitations of liability and dispute resolution procedures.`,
  },
  {
    id: 'using-services',
    title: '2. Using our Services',
    content: `**Eligibility**: You must be at least 13 years of age (or the minimum age of digital consent in your country of residence) to create an account and use the Service. If you are under 18, you must have your parent or legal guardian's permission to use the Service.

**Account Registration**: You must provide accurate and complete information to register for an account. You are responsible for maintaining the security of your credentials and for all activities that occur under your account. If you believe your account has been compromised, contact us immediately.

**Usage Limits & Rates**: We provide both free and paid tiers of access. Free tier users are subject to rate limits (such as 50 requests per hour) and standard compute queues. You agree to respect these limits and not attempt to bypass them through multiple accounts or automated scripts.`,
  },
  {
    id: 'user-content',
    title: '3. Your Content',
    content: `**Prompts and Outputs**: You may provide inputs to the Service ("Prompts") and receive generated outputs ("Outputs"). Together, Prompts and Outputs are "Your Content." You are responsible for Your Content, including ensuring that it does not violate any applicable law or these Terms.

**Ownership**: As between you and Codeva, you retain all ownership rights in your Prompts. To the extent permitted by law, we assign to you all our rights, title, and interest in and to the Outputs generated in response to your Prompts.

**Data Training Policy**: We value your privacy. We do not use Your Content (conversations, documents, or logs) to train our AI models without your explicit consent. Your data remains yours.`,
  },
  {
    id: 'acceptable-use',
    title: '4. Acceptable Use',
    content: `You must comply with our Acceptable Use Policy when using the Service. Specifically, you agree not to use the Service to:

• Develop, generate, or distribute harmful, illegal, or malicious software.
• Generate content that violates intellectual property rights, promotes hate speech, or incites violence.
• Conduct unauthorized penetration testing or security scanning.
• Reverse engineer, scrape, or extract model weights from our gateway nodes.
• Bypass safety filters, guardrails, or rate limiters.`,
  },
  {
    id: 'intellectual-property',
    title: '5. Our Intellectual Property',
    content: `The Service, including its software, UI/UX design, logos, assets, and documentation, is the exclusive property of Codeva and protected by copyright, trademark, and other laws.

You may not copy, modify, distribute, sell, lease, or reverse engineer any part of our Service. The brand names, logos (including the Codeva mark), and product titles are trademarks of Codeva.`,
  },
  {
    id: 'fees-payment',
    title: '6. Fees & Paid Subscriptions',
    content: `**Subscription Fees**: If you sign up for a paid subscription (such as Codeva Pro), you agree to pay the fees associated with that plan. All payments are billed in advance on a recurring monthly basis.

**Billing & Stripe**: Billing operations are securely handled through Stripe. You must provide a valid payment method. You can cancel your subscription at any time from your account dashboard, and you will retain access until the end of your billing cycle.

**Refunds**: Subscription fees are non-refundable except as required by law or as expressly stated in our billing policy.`,
  },
  {
    id: 'termination',
    title: '7. Term & Termination',
    content: `**Termination by You**: You may stop using the Service and delete your account at any time by accessing your profile settings.

**Termination by Us**: We reserve the right to suspend or terminate your access to the Service immediately, with or without notice, if we believe you have violated these Terms, engaged in illegal activity, or created liability for us.

**Effect of Termination**: Upon account deletion, all your conversation histories, custom personas, and settings will be permanently purged within 30 days.`,
  },
  {
    id: 'liability-limitations',
    title: '8. Disclaimers & Liability',
    content: `**AI Output Disclaimer**: The Service provides outputs generated by artificial intelligence. Outputs may contain inaccuracies, hallucinations, or outdated information. You should independently verify any output before relying on it. The Service is not a substitute for professional legal, medical, or financial advice.

**Warranty Disclaimer**: The Service is provided "as is" and "as available," without warranty of any kind, express or implied.

**Limitation of Liability**: To the maximum extent permitted by law, Codeva shall not be liable for any indirect, incidental, special, or consequential damages, including loss of profits, data, or goodwill, arising from your use of the Service.`,
  },
  {
    id: 'disputes',
    title: '9. Dispute Resolution',
    content: `These Terms shall be governed by and construed in accordance with the laws of our operating jurisdiction.

Any disputes arising from these Terms or your use of the Service shall be resolved through binding arbitration on an individual basis. You waive any right to participate in class actions or class-wide arbitration.`,
  },
]

export default function ConsumerTermsPage() {
  return <>
    <SEOHead
        title="Consumer Terms of Service"
        description="Codeva consumer terms of service. Usage rules, user content details, billing policies, and legal agreements."
        path="/legal/consumer-terms"
        keywords={['consumer terms', 'terms of service', 'user agreement', 'Codeva', 'AI terms']}
      />
    <Publication title="Consumer Terms of Service" category="Legal &amp; policies" sections={SECTIONS}
      updated={<>Updated {LAST_UPDATED} · Effective immediately</>}
      note={<p>These Consumer Terms were last updated on {LAST_UPDATED}. For legal inquiries or support requests, please contact our team at <a href="mailto:cybermindcli@cybermindcli.com" className="text-[#D97757] hover:underline">cybermindcli@cybermindcli.com</a>.</p>}>
      These Consumer Terms govern your access to and personal use of Codeva. By using our platform, you agree to comply with these rules. If you represent an organization or intend to use our API programmatically, please refer to our <a href="/legal/commercial-terms" className="text-[#D97757] hover:underline font-medium">Commercial Terms</a>.
    </Publication>
  </>
}
