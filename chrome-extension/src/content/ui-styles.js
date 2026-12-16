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

const DARK = `
  --surface:#20211e; --subtle:#2c2d29; --line:#43463f; --text:#f5f4ee; --muted:#c5c4b9;
  --brand:#f1a58b; --on-brand:#251a13; --add:#b8eccc; --remove:#ffc0bf;
  --add-bg:#28503a; --remove-bg:#532e30;
`
export const CARD_CSS = `
:host { all:initial; position:fixed; top:0; left:0; width:0; height:0; z-index:2147483647;
  --surface:#fff; --subtle:#f6f5f1; --line:#deded7; --text:#252620; --muted:#62645b;
  --brand:#a94528; --on-brand:#fff; --add:#16512f; --remove:#8b3336;
  --add-bg:#dbf3e3; --remove-bg:#ffebeb;
}
:host([data-theme="dark"]) { ${DARK} }
@media (prefers-color-scheme:dark) { :host(:not([data-theme="light"])) { ${DARK} } }
.card { position:fixed; width:min(342px, 100vw - 16px); max-height:calc(100vh - 16px); overflow-y:auto;
  overscroll-behavior:contain; overflow-wrap:anywhere; box-sizing:border-box; padding:17px; border-radius:17px;
  background:var(--surface); color:var(--text); font:13px/1.45 'Segoe UI Variable Text','Segoe UI',system-ui,sans-serif;
  box-shadow:0 4px 12px #16140d12, 0 16px 48px #16140d24; border:1px solid var(--line); }
.card[hidden] {display:none}
.kind { display:flex; align-items:center; gap:7px; font-size:11px; letter-spacing:.04em; text-transform:uppercase; font-weight:650;
  margin:0 24px 10px 0; color:var(--muted); }
.kind:before {content:''; background:var(--brand); width:8px; height:8px; border-radius:50%}
.kind[data-kind=spelling]:before {background:${COLORS.spelling}}
.kind[data-kind=grammar]:before {background:${COLORS.grammar}}
.kind[data-kind=clarity]:before {background:${COLORS.clarity}}
.kind[data-kind=punctuation]:before {background:${COLORS.punctuation}}
.title {font-weight:650; font-size:17px; letter-spacing:-.025em; margin-bottom:7px}
.stats {margin-bottom:10px; color:var(--muted); font-variant-numeric:tabular-nums}
.context, .diff {padding:11px 12px; background:var(--subtle); border-radius:10px; margin-bottom:12px; white-space:pre-wrap; line-height:1.65}
.context mark {color:var(--text); background:none; text-decoration:underline var(--brand) 2px; text-underline-offset:3px}
.change {font-size:16px; margin:6px 0; white-space:pre-wrap}
del, ins {border-radius:4px; padding-block:1px}
del {color:var(--remove); background:var(--remove-bg)}
ins {font-weight:600; color:var(--add); background:var(--add-bg); text-decoration:none}
.change del, .change ins {padding:1px 5px}
.diff del + ins, .diff ins + del {margin-left:4px}
.diff {margin-bottom:3px; max-height:min(180px, 42vh); overflow-y:auto; overscroll-behavior:contain}
.card > button.preview-toggle {margin:0 0 7px}
.why {color:var(--muted); margin-bottom:13px}
.row {display:flex; gap:6px; flex-wrap:wrap}
button {font:inherit; font-weight:600; border-radius:8px; padding:6px 10px; cursor:pointer; border:1px solid var(--line);
  background:var(--surface); color:var(--text); max-width:100%; overflow-wrap:anywhere}
button.primary {background:var(--brand); color:var(--on-brand); border-color:var(--brand)}
button.link,button.close {border-color:transparent; color:var(--muted); background:transparent}
button.link {font-size:12px; padding:5px 4px}
.card > button.link {margin-top:7px}
button.close {position:absolute; right:10px; top:9px; width:28px; height:28px; padding:0; font:20px/1 system-ui}
button:hover:not(.primary) {background:var(--subtle); color:var(--text)}
button.primary:hover {filter:brightness(1.08)}
button:focus-visible {outline:2px solid var(--brand); outline-offset:2px}
.note {margin-top:12px; padding-top:9px; border-top:1px solid var(--line); font-size:11px; color:var(--muted)}
`
