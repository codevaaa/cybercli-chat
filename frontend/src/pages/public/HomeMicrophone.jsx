import { useId } from 'react'

// Match the cream enamel, copper shell and dark ink of the computer in the hero.
export default function HomeMicrophone() {
  const id = useId()
  const heights = [4, 9, 5, 13, 26, 17, 7, 21, 48, 72, 43, 20, 28, 59, 88, 54, 25, 38, 13, 20, 42]
  return (
    <svg viewBox="0 0 640 444" fill="none" className="desk-art" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'metal'}>
          <stop stopColor="#c9ae8b"/><stop offset=".28" stopColor="#fff6de"/>
          <stop offset=".7" stopColor="#eedcc0"/><stop offset="1" stopColor="#a48e74"/>
        </linearGradient>
        <linearGradient id={id + 'copper'} x2=".35" y2="1">
          <stop stopColor="#ffbc86"/><stop offset=".62" stopColor="#e87342"/><stop offset="1" stopColor="#a73e21"/>
        </linearGradient>
        <pattern id={id + 'mesh'} width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#afa392" opacity=".48"/>
        </pattern>
        <g id={id + 'wave'} stroke="var(--coral)" strokeWidth="5" strokeLinecap="round">
          {heights.map((h, i) => <path key={i} d={`M${i * 10} ${-h}v${2 * h}`}/>)}
        </g>
      </defs>
      <g className="desk-waves">
        <use href={'#' + id + 'wave'} transform="translate(5 185)"/>
        <use href={'#' + id + 'wave'} transform="translate(635 185) scale(-1 1.25)"/>
      </g>
      <ellipse cx="316" cy="390" rx="199" ry="35" fill="#100e0b" opacity=".56"/>
      <path d="M350 251c-6 172 147 22 178 65s-92 7-58 44q23 23 128 20" stroke="#903b1f" strokeWidth="11"/>
      <path d="M350 248c-6 172 147 22 178 65s-92 7-58 44q23 23 128 20" stroke="#ff975d" strokeWidth="6"/>
      <g stroke="#211b16" strokeWidth="4" strokeLinejoin="round" fill={'url(#' + id + 'metal)'}>
        <path d="M207 371v14a113 29 0 0 0 226 0v-14" fill="#9f8b76"/>
        <ellipse cx="320" cy="371" rx="113" ry="29"/>
        <path d="M277 347v23a43 13 0 0 0 86 0v-23" fill={'url(#' + id + 'copper)'}/>
        <ellipse cx="320" cy="347" rx="43" ry="12" fill="#ffcba0"/>
        <path d="M301 289v56q19 12 38 0v-56"/>
        <path d="M209 160v39a111 111 0 0 0 222 0v-39h-20v39a91 91 0 0 1-182 0v-39z"/>
        <g transform="rotate(12 320 169)">
          <rect x="234" y="29" width="172" height="230" rx="72" fill={'url(#' + id + 'copper)'}/>
          <rect x="232" y="29" width="151" height="230" rx="66"/>
          <rect x="243" y="42" width="129" height="201" rx="56" fill="#252421"/>
          <rect x="243" y="42" width="129" height="201" rx="56" stroke="none" fill={'url(#' + id + 'mesh)'}/>
          <path d="M307 31v219M253 67h109M245 91h124M241 115h132M241 139h132M241 163h132M244 187h126M250 211h114" stroke="#ead6b6" strokeWidth="10"/>
          <rect x="283" y="116" width="48" height="48" rx="11" fill="#ff905b"/>
          <path d="M296 140h5m6-6v12m6-6h5" strokeLinecap="round"/>
        </g>
        {[218, 422].map(x => (
          <g key={x}>
            <circle cx={x} cy="167" r="19" fill="#ba9e81"/>
            <circle cx={x - 3} cy="164" r="16"/>
            <path d={`M${x - 9} 170l12-12`}/>
          </g>
        ))}
      </g>
    </svg>
  )
}
