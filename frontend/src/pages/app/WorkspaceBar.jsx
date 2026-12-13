import {Link, NavLink} from 'react-router-dom'
import {ArrowLeft, LayoutGrid, Folder, Library, Workflow, Users, Compass} from 'lucide-react'
import {CodevaWordmark} from '../../components/ui/CodevaLogo'

const pages = [
  ['/workspace','Overview',LayoutGrid],
  ['/projects','Projects',Folder],
  ['/library','Library',Library],
  ['/workflows','Workflows',Workflow],
  ['/agents','Agents',Users],
  ['/discover','Discover',Compass]
]

export default function WorkspaceBar({voiceSettings = false}) {
  return <header className="cv-workspace-bar">
    <Link to="/workspace" aria-label="Codeva workspace"><CodevaWordmark size={31}/></Link>
    <nav aria-label="Workspace pages">
      {pages.map(([path,title,Icon]) => <NavLink key={path} to={path}>
        <Icon size={15} aria-hidden/>{title}
      </NavLink>)}
    </nav>
    <Link to={voiceSettings ? '/voice' : '/chat'}><ArrowLeft size={15} aria-hidden/>{voiceSettings ? 'Voice studio' : 'Back to chat'}</Link>
  </header>
}
