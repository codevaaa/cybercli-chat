// Styles for extension UI. They live inside shadow roots, so page CSS cannot
// reach them and these rules cannot leak into the page.
export const COLORS = { spelling: '#e5484d', grammar: '#d9822b', punctuation: '#3e8ed0', clarity: '#7c5cd6' }
export const BRAND = '#D97757'

export const OVERLAY_CSS = `
:host { all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483646; }
.clip { position: fixed; overflow: hidden; pointer-events: none; }
.u { position: absolute; height: 2px; border-radius: 1px; opacity: .95; }
.badge { position: fixed; width: 22px; height: 22px; border-radius: 50%; border: 0; padding: 0; cursor: pointer; pointer-events: auto;
  background: #fff; color: #333; font: 600 11px/22px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 4px rgba(0,0,0,.35); outline: 2px solid ${BRAND}; outline-offset: -2px; }
.badge[data-state="issues"] { background: ${BRAND}; color: #fff; outline-color: ${BRAND}; }
.badge[data-state="clean"] { background: #2f9e6f; color: #fff; outline-color: #2f9e6f; }
.badge[data-state="checking"] { animation: pulse 1s ease-in-out infinite; }
.badge[data-state="offline"], .badge[data-state="signed-out"], .badge[data-state="paused"], .badge[data-state="consent"] { background: #6b6f76; color: #fff; outline-color: #6b6f76; }
.badge[data-state="unavailable"] { background: #b3261e; color: #fff; outline-color: #b3261e; }
@keyframes pulse { 50% { opacity: .45; } }
@media (prefers-reduced-motion: reduce) { .badge[data-state="checking"] { animation: none; } }
`

export const CARD_CSS = `
:host { all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; }
.card { position: fixed; width: 288px; box-sizing: border-box; padding: 12px 14px; border-radius: 10px; background: #1f1f1e; color: #f1efe9;
  font: 13px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.45); border: 1px solid #3a3936; }
.card[hidden] { display: none; }
.kind { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; font-weight: 600; margin-bottom: 6px; }
.change { font-size: 14px; margin-bottom: 6px; word-break: break-word; }
.del { text-decoration: line-through; opacity: .65; }
.ins { font-weight: 600; color: #8fd6b0; }
.why { color: #c9c6bc; margin-bottom: 10px; }
.row { display: flex; gap: 6px; flex-wrap: wrap; }
button.act { font: inherit; font-weight: 600; border-radius: 7px; padding: 5px 10px; cursor: pointer; border: 1px solid #4a4843; background: #2a2927; color: #f1efe9; }
button.act.primary { background: ${BRAND}; border-color: ${BRAND}; color: #fff; }
button.act:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.note { margin-top: 8px; font-size: 11px; color: #a9a69b; word-break: break-word; }
.title { font-weight: 700; margin-bottom: 4px; }
`
