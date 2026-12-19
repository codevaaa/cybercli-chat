import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, ArrowUpRight } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import SEOHead from '@components/seo/SEOHead'
import { Group, Paths } from './Atlas'

const version = '1.8.0'
const archive = `/releases/codic-extension-${version}.zip`
const screens = [
  ['Assistant', 'assistant-light', 'Side panel with actions for page summaries, source comparison, writing and code review'],
  ['Writing review', 'writing-revision', 'A proposed edit with changes highlighted and options to apply, copy or dismiss it'],
]

export default function ChromeExtensionPage() {
  const [active, select] = useState(0)
  const reduced = useReducedMotion()
  const [, image, description] = screens[active]
  return <div className="at-shell">
    <SEOHead title="Codic for Chrome — Writing and research in your browser" path="/chrome-extension" />
    <header className="at-hero" data-art="browser">
      <div className="at-intro">
        <span className="at-eyebrow">Codic for Chrome · v{version}</span>
        <h1>Read across tabs.<br />Write in place.</h1>
        <p>Compare up to four sources beside the page you’re reading. Select a line in your draft to see a rewrite before changing a word.</p>
        <div className="at-actions">
          <a download href={archive}><Download size={16}/> Download extension ZIP</a>
          <Link to="/auth/login?from=extension">Connect account <ArrowUpRight size={16}/></Link>
        </div>
        <div className="mt-5 text-sm text-stone-400">Manual installation · <a className="underline underline-offset-4" href={archive+'.sha256'} download>SHA-256 checksum</a></div>
      </div>
      <figure className="min-w-0 flex flex-col items-center">
        <motion.img key={image} initial={reduced ? false : {opacity:0, y:8}} animate={{opacity:1, y:0}} transition={{duration:.22}}
          src={'/releases/'+image+'.png'} alt={description} width="400" height="850"
          className="w-[min(265px,100%)] rounded-2xl border border-white/15 shadow-2xl" />
        <figcaption className="at-tabs justify-center">
          {screens.map(([title], i)=><button key={title} type="button" aria-pressed={active===i} onClick={()=>select(i)}>{title}</button>)}
        </figcaption>
      </figure>
    </header>
    <Group title="Set up your side panel">
      <Paths items={[
        ['Extract the ZIP','Unzip the download to a folder you’ll keep. Open chrome://extensions in Chrome and turn on Developer mode.'],
        ['Load the folder','Choose Load unpacked and select the folder containing manifest.json. Reload any pages that were already open.'],
        ['Connect Codic','Open the extension from the Chrome toolbar. Choose sign in, complete the website prompt and check for Connected in the panel.','/auth/login?from=extension'],
      ]}/>
    </Group>
    <Group title="Try it on your next draft">
      <Paths items={[
        ['Compare two pages','Open Add sources, choose Open tabs and inspect each excerpt. Ask which claims the two sources disagree on, then follow the numbered links.'],
        ['Rewrite one passage','Choose Writing, select a passage and try one of ten styles. Review the changes, apply only what you want and undo an edit if needed.'],
        ['Review a snippet','Attach a code selection and choose Review code. Ask for an explanation or a test for an edge case. Remove secrets before sharing.'],
      ]}/>
    </Group>
    <Group title="Before you share">
      <details><summary>What leaves my browser?</summary><p>AI requests send submitted text and attached context through Codeva and its model providers. Screenshot analysis and citations can start processing as soon as you choose them. Inspect any attached content before sending a chat message.</p></details>
      <details><summary>Where can I pause writing assistance?</summary><p>Pause it on the current site or switch it off in extension settings. Chrome internal pages and some specialized editors restrict access. You can still paste a draft into Writing.</p></details>
      <details><summary>How do I update a manual installation?</summary><p>Back up important drafts. Extract the new version into the same folder as the existing installation, then select Reload on the extension card in chrome://extensions. Check the version and refresh your open tabs.</p></details>
      <div className="at-actions"><Link to="/help">Help center</Link><Link to="/privacy-policy">Privacy policy</Link><Link to="/docs/vscode-extension">VS Code extension</Link><Link to="/downloads">Desktop app</Link></div>
    </Group>
  </div>
}
