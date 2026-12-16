import {useState} from 'react'
import {Atlas,Group,Paths} from './Atlas'

const examples=[
 ['Explain','Explain Selection','Select the smallest function you want to understand. Check which inputs can be empty.'],
 ['Edit','Refactor Selection','Start with a clean diff. Read each change and check that existing callers still work.'],
 ['Test','Generate Tests for Selection','Choose the changed function. Review the assertions and run the generated tests locally.'],
 ['Debug','Fix / Debug Selection','Select the failing block. Compare the proposed change against a reproducible test case.']
]
export default function ExtensionDocsPage(){
  const [index,set]=useState(0)
  const [,command,tip]=examples[index]
  return <Atlas path="/docs/vscode-extension" title="CyberCoder for VS Code" art="computer" category="Developer guides / Extension" summary="Move from a selected function to an explanation, a small change and a test without leaving your editor." actions={[['Downloads','/downloads'],['Developer hub','/developers']]}>
    <Group title="Connect the extension"><Paths items={[['Install','Use VS Code 1.85 or later. With a trusted CyberCoder package, open Extensions, choose the actions menu and select Install from VSIX.'],['Sign in','Open the command palette with Ctrl or Cmd + Shift + P. Run CyberCoder: Sign In and complete the account prompt.'],['Open chat','Open a trusted folder. Run CyberCoder: Open Chat. Select a few lines and use Add Selection to Chat to include them.']]}/></Group>
    <Group title="Command palette">
      <div className="at-tabs">{examples.map(([label],i)=><button key={label} aria-pressed={i===index} onClick={()=>set(i)}>{label}</button>)}</div>
      <div aria-live="polite"><pre>{'> CyberCoder: '+command}</pre><p>{tip}</p></div>
    </Group>
    <Group title="Workspace access">
      <p>Check the files you include before sending a request. Keep credentials and private configuration out of selections. Review proposed edits in source control and read commands before allowing them to run.</p>
      <details><summary>Commands are missing</summary><p>Confirm the extension is enabled for the current VS Code profile. Reload the editor window, then search for CyberCoder in the command palette.</p></details>
      <details><summary>I changed accounts</summary><p>Run CyberCoder: Sign Out. Start a new sign-in and verify which account the browser shows before continuing.</p></details>
    </Group>
    <Group title="Next steps"><Paths items={[['Service status','Check provider connectivity.','/status'],['Usage guide','Plan smaller tasks and track usage.','/usage-limit-best-practices'],['Get help','Report an issue with your editor and extension versions.','/help']]}/></Group>
  </Atlas>
}
