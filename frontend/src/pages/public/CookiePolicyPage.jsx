import Publication from './Publication'
import SEOHead from '@components/seo/SEOHead'

const LAST_UPDATED = 'May 20, 2026'

const SECTIONS = [
  {
    id: 'what-are-cookies',
    title: '1. What Are Cookies',
    content: `Cookies are small text files stored on your device (computer, tablet, or mobile) when you visit a website. They do not damage your device and cannot search your computer for private information. Instead, they act as a memory for the website, allowing it to recognize your device when you return and provide a more personalized, seamless user experience.`,
  },
  {
    id: 'how-we-use',
    title: '2. How We Use Cookies',
    content: `We use cookies to enable core functionality, verify user identity, store preferences, and analyze platform performance. Specifically, our cookies fall into these categories:

**Essential Cookies**: Absolutely necessary for the website to function. They enable secure session management, keep you logged into your account, and prevent CSRF (Cross-Site Request Forgery) attacks. These cannot be disabled.

**Authentication Cookies**: Used to maintain your login session securely. They verify your credentials and authorize access to your chats and workspace projects.

**Preference Cookies**: Remember your user choices, including your selected AI model, custom instructions, sidebar toggle states, and theme selection. These improve usability and ensure a consistent experience across sessions.

**Analytics Cookies**: Help us understand aggregate user metrics, such as popular features, page load latencies, and route usage. They are used exclusively to improve platform speed and usability.`,
  },
  {
    id: 'managing-cookies',
    title: '3. Managing Cookies',
    content: `You have the right to decide whether to accept or reject cookies. Most web browsers automatically accept cookies by default, but you can usually modify your browser settings to decline cookies if you prefer.

If you choose to disable cookies, please note that you may not be able to sign in or use many of the interactive features of Codeva. Essential functionalities, including conversation tracking and multi-model routing, rely directly on secure cookie storage.`,
  },
  {
    id: 'third-party',
    title: '4. Third-Party Cookies',
    content: `We prioritize user privacy and data minimization. We do not use third-party advertising or retargeting cookies, nor do we share tracking identifiers with marketing networks.

Any performance analytics we perform are handled using privacy-respecting analytics providers with data fully anonymized and stored within secure EU regions.`,
  },
]

export default function CookiePolicyPage() {
  return <>
    <SEOHead
        title="Cookie Policy"
        description="Codeva cookie policy. Learn about the cookies we use, their purposes, and how to manage your preferences."
        path="/cookie-policy"
        keywords={['cookie policy', 'cookies', 'tracking', 'Codeva', 'privacy']}
      />
    <Publication title="Cookie Policy" category="Legal &amp; policies" sections={SECTIONS}
      updated={<>Updated {LAST_UPDATED} · Effective immediately</>}
      note={<p>Last updated: {LAST_UPDATED}. Contact <a href="mailto:cybermindcli@cybermindcli.com" className="text-orange-400">cybermindcli@cybermindcli.com</a> with questions about this Cookie Policy.</p>}>
      Codeva uses cookies and similar storage technologies to maintain secure logins, remember your model and interface configurations, and analyze overall site performance. We do not use advertising tracking cookies.
    </Publication>
  </>
}
