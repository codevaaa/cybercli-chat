import { useId } from 'react'

// Separate phosphor drawings keep the preview legible down to phone sizes.
function Display({ mode }) {
  if (mode === 'Code') return (
    <g fill="none" stroke="currentColor" strokeWidth="12" strokeLinejoin="round">
      <path d="M151 102l-41 37 41 36M244 102l41 37-41 36M215 79l-35 118"/>
      <path strokeWidth="6" d="M100 71h32M265 203h32" />
    </g>
  )
  if (mode === 'Browse') return (
    <g fill="none" stroke="currentColor" strokeWidth="6">
      <circle cx="198" cy="137" r="74"/>
      <ellipse cx="198" cy="137" rx="36" ry="74"/>
      <path d="M124 137h148m-137-39q63 25 126 0m-126 78q63-25 126 0"/>
      <path fill="currentColor" stroke="#242222" strokeWidth="5" d="M235 145l9 73 17-21 18 24 15-12-19-23 27-6z" />
    </g>
  )
  return (
    <g fill="currentColor">
      <path d="M131 68h132v10h10v10h10v82h-10v10h-10v10h-78l-42 30v-30h-12v-10h-10v-10h-10V88h10V78h10z" />
      <g fill="#252422">
        <path d="M155 102h12v25h-12zm72 0h12v25h-12z" />
        <path d="M173 139v8h8v7h32v-7h8v-8" fill="none" stroke="#252422" strokeWidth="8"/>
      </g>
      <path d="M305 69h7v13h13v7h-13v13h-7V89h-13v-7h13zM78 159h6v9h9v6h-9v9h-6v-9h-9v-6h9z"/>
    </g>
  )
}

const rows = [
  [1,1,1,1,1,1,1,1,1,1,1,1,2],
  [1.5,1,1,1,1,1,1,1,1,1,1,1,1.5],
  [1.8,1,1,1,1,1,1,1,1,1,1,2.2],
  [2.2,1,1,1,1,1,1,1,1,1,2.8],
  [1.4,1.4,1.2,6,1.2,1.4,1.4],
]

function Keyboard() {
  return (
    <g transform="matrix(1 .09 -1 .71 159 435)" stroke="#3a3029" strokeWidth="2.5">
      <rect x="17" y="17" width="416" height="111" rx="10" fill="#65564c"/>
      <rect width="416" height="111" rx="9" fill="#f0e4cc" />
      <rect x="11" y="7" width="394" height="97" rx="5" fill="#332e2b" />
      {rows.map((row, i) => {
        let x = 14
        return row.map((size, j) => {
          const width = size * 27.7 - 2
          const accent = (i === 0 && j === 0) || (i === 2 && j === row.length - 1)
          const dark = size > 1 && size < 3
          const left = x
          x += size * 27.7
          return (
            <g key={i + '-' + j} transform={`translate(${left} ${9 + i * 18.7})`} strokeWidth="1.4">
              <rect width={width} y="3" height="15" rx="3" fill={accent ? '#923814' : dark ? '#231f1b' : '#a1927a'} />
              <rect width={width} height="14" rx="3" fill={accent ? '#ff7e48' : dark ? '#685e55' : '#fff4dc'} />
              {size < 2 && <path d="M6 5h4" stroke={dark ? '#dfcfbb' : '#8f8274'}/>}
            </g>
          )
        })
      })}
    </g>
  )
}

export default function HomeComputer({ mode }) {
  const id = useId()
  const paint = name => 'url(#' + id + name + ')'
  return (
    <svg className="desk-art" viewBox="0 0 720 590" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id={id+'case'} x2="0.22" y2="1">
          <stop stopColor="#fff6df"/><stop offset="1" stopColor="#d6c4a9"/>
        </linearGradient>
        <linearGradient id={id+'glass'} x2=".66" y2="1">
          <stop stopColor="#49443d"/><stop offset=".44" stopColor="#262726"/><stop offset="1" stopColor="#171817"/>
        </linearGradient>
        <linearGradient id={id+'shell'} x2=".4" y2="1">
          <stop stopColor="#f39b67"/><stop offset=".46" stopColor="#de663a"/><stop offset="1" stopColor="#92361b"/>
        </linearGradient>
        <pattern id={id+'lines'} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 2h4" stroke="#0a0a0a" strokeOpacity=".24" />
        </pattern>
        <pattern id={id+'halftone'} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="2" cy="2" r="1.15" fill="#221e17" opacity=".3"/>
        </pattern>
      </defs>
      <ellipse cx="369" cy="460" rx="340" ry="86" fill="#100e0b" opacity=".52" />
      <g stroke="#161512" strokeWidth="4" strokeLinejoin="round">
        {/* Hardware and its cabling share the same oblique projection. */}
        <path d="M541 338C716 288 721 450 651 424S697 363 672 452Q666 466 629 470" stroke="#8a361e" strokeWidth="10"/>
        <path d="M541 335C716 285 721 447 651 421S697 360 672 449Q666 463 629 467" stroke="#ff9664" strokeWidth="6"/>
        <path d="M214 387q-126-2-122 27t98 26" stroke="#b9a78e" strokeWidth="7"/>
        <path d="M182 391l102-60 325 30v47l-102 57-325-31z" fill="#827565"/>
        <path d="M182 392l325 30v43l-325-30z" fill="#c2b29a"/>
        <path d="M155 87l102-53q10-6 23-4l332 30q32 2 32 34v268q0 19-16 27l-106 55z" fill={paint('shell')}/>
        <path d="M154 90l103-56q10-6 23-4l332 30q12 1 19 7l-108 60z" fill="#ffc59a" strokeWidth="2"/>
        <path d="M531 147l111-60v280l-111 66z" fill={paint('halftone')} stroke="none"/>
        <path d="M152 89l48-26q12-7 34-5l339 30q18 3 18 25v287l-63 37z" fill="#948572"/>
        <path d="M151 91l51-28q11-6 32-5l339 31q9 0 14 6l-64 36z" fill="#f8ebcf" strokeWidth="2"/>
        <g transform="matrix(1 .09 -1 .55 254 55)" fill="#6a3a2a" stroke="none">
          {Array.from({ length: 25 }, (_, i) => <rect key={i} x={i*12} width="6" height="28" rx="2"/>)}
        </g>
        <g transform="matrix(1 -.55 0 1 599 242)" fill="#592515" stroke="none">
          {Array.from({ length: 11 }, (_, i) => <rect key={i} y={i*10} width="36" height="5" rx="2"/>)}
        </g>
        <g transform="matrix(1 .09 0 1 139 82)">
          <rect width="398" height="330" rx="23" fill={paint('case')}/>
          <rect x="5" y="5" width="388" height="320" rx="20" stroke="#fffdf1" strokeOpacity=".65" strokeWidth="2"/>
          <rect x="19" y="19" width="360" height="238" rx="25" fill="#978570" stroke="#ab9a83" strokeWidth="2"/>
          <rect x="25" y="26" width="348" height="226" rx="23" fill="#4a4137"/>
          <rect x="34" y="34" width="330" height="210" rx="28" fill={paint('glass')}/>
          <path d="M43 152V65q0-22 22-22h153Q96 70 43 152" fill="#fff" opacity=".055" stroke="none"/>
          <g key={mode} className="desk-display" stroke="none"><Display mode={mode}/></g>
          <rect x="34" y="34" width="330" height="210" rx="28" fill={paint('lines')} stroke="none"/>
          <rect x="25" y="275" width="99" height="33" rx="4" fill="#3b3730" strokeWidth="1"/>
          <text x="74" y="297" textAnchor="middle" stroke="none" fontSize="18" fontFamily="monospace" fontWeight="bold" fill="#fcf3df">CODEVA</text>
          <circle cx="146" cy="292" r="6" fill="var(--phosphor)" stroke="#706252" strokeWidth="3" />
          <path d="M224 286h143" stroke="#aFA08a" strokeWidth="18" strokeLinecap="round"/>
          <path d="M224 286h143" stroke="#262321" strokeWidth="11" strokeLinecap="round"/>
          <rect x="335" y="300" width="33" height="10" rx="3" fill="#ff7441" strokeWidth="2"/>
        </g>
        <Keyboard/>
        <g transform="matrix(1 .09 -.8 .67 593 457)">
          <rect x="10" y="14" width="72" height="101" rx="31" fill="#5c5046"/>
          <rect width="72" height="101" rx="31" fill={paint('case')}/>
          <path d="M1 43h70M36 0v43" strokeWidth="2"/>
          <rect x="30" y="12" width="12" height="21" rx="4" fill="#e47241" strokeWidth="2"/>
        </g>
      </g>
    </svg>
  )
}
