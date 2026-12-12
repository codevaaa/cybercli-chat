// A cut annulus with three concentric tracks, shared with the favicon.
export function CodevaMark({size=40,className='',color='#ef825b'}) {
  return <svg className={'cv-mark '+className} role="img" aria-label="Codeva logo mark" width={size} height={size} viewBox="0 0 48 48" fill="none" style={{color,flexShrink:0}}>
    <g stroke="currentColor" strokeWidth="5.5" transform="rotate(-20 24 24)">
      <path d="M41.8 13.2a20.8 20.8 0 1 0 0 21.6"/>
      <path d="M36 17a14 14 0 1 0 0 14" opacity=".85"/>
      <path d="M30 20a7.2 7.2 0 1 0 0 8" opacity=".65"/>
    </g>
  </svg>
}
export function CodevaWordmark({size=36,className='',textClassName='',color}) {
  return <span className={'inline-flex items-center gap-2 '+className} aria-label="Codeva">
    <CodevaMark size={size} color={color}/>
    <span className={textClassName} style={{fontSize:size*.71,fontWeight:650,letterSpacing:'-.055em',lineHeight:1}}>Codeva</span>
  </span>
}
export default CodevaMark
