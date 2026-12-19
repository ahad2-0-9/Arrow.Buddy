// Each mascot travels with its own gadget and finishes a job with its own signature move (no emoji).
// Gadgets are SVG layers inside #head, so they swing and scale with the head. Sizes are % of the head box.
//   claude  rocket booster under the head          -> done: its orange spark-burst blooms behind it
//   doom    a green cape drops over him, he rises   -> done: a metal glint across the mask, the cape swirls shut
//           out of it and it trails as he flies
//   batman  scalloped glider wings spread           -> done: a bat-signal flashes behind
//   spider  a web line swings him                   -> done: a web splat behind
//   joker   a bunch of purple and green balloons    -> done: a joker card flips in and spins off
//   rocker  rides a flying-V guitar like a board    -> done: a lightning strike
//   cloud   trails little puffs of wind             -> done: a rainbow draws over it
//   others  twin-tank jetpack                       -> done: a drawn check mark and ring
const CSS = `
.gd { position: absolute; pointer-events: none; overflow: visible; }
.gd svg { width: 100%; height: 100%; overflow: visible; display: block; }
.gd.back { z-index: -1; } .gd.front { z-index: 3; }
.gd.out { animation: gd-out .26s ease-in forwards !important; }
@keyframes gd-out { to { opacity: 0; transform: scale(.6) } }
@keyframes gd-flick { from { transform: scaleY(.78) scaleX(1.08) } to { transform: scaleY(1.2) scaleX(.9) } }
@keyframes gd-rise-in { from { transform: translateY(40%); opacity: 0 } to { transform: none; opacity: 1 } }

/* claude: rocket */
.gd-rocket { left: 32%; top: 84%; width: 36%; height: 80%; animation: gd-rise-in .22s cubic-bezier(.2,.9,.3,1) both; }
.gd-rocket .flame { transform-origin: 50% 0; transform-box: fill-box; animation: gd-flick 70ms ease-in-out infinite alternate; }
.gd-burst { left: -35%; top: -35%; width: 170%; height: 170%; animation: gd-burst 1.1s cubic-bezier(.15,.8,.3,1) forwards; }
@keyframes gd-burst { 0% { transform: scale(.3) rotate(-30deg); opacity: 0 } 25% { opacity: 1 } 100% { transform: scale(1.05) rotate(25deg); opacity: 0 } }

/* doom: cape */
.gd-capedrop { left: -18%; top: -22%; width: 136%; height: 150%; transform-origin: 50% 0;
  animation: gd-capedrop .62s cubic-bezier(.5,0,.3,1) forwards; }
@keyframes gd-capedrop { 0% { transform: translateY(-70%) scaleY(.2); opacity: 0 } 30% { transform: none; opacity: 1 }
  55% { transform: none; opacity: 1 } 100% { transform: translateY(55%) scaleY(.25); opacity: 0 } }
.gd-cape { left: -10%; top: 30%; width: 120%; height: 150%; transform-origin: 50% 0;
  animation: gd-cape-in .3s .42s cubic-bezier(.2,.9,.3,1) both, gd-billow .5s .72s ease-in-out infinite alternate; }
@keyframes gd-cape-in { from { transform: scaleY(.1); opacity: 0 } to { transform: none; opacity: 1 } }
@keyframes gd-billow { from { transform: skewX(-7deg) scaleX(1) } to { transform: skewX(8deg) scaleX(.93) } }
.gd-glint { left: 6%; top: 6%; width: 88%; height: 88%; border-radius: 50%; overflow: hidden; }
.gd-glint::after { content: ''; position: absolute; top: -20%; bottom: -20%; width: 28%; left: -40%;
  background: linear-gradient(90deg, transparent, rgba(255,255,255,.85), transparent); transform: skewX(-20deg);
  animation: gd-glint .7s .1s cubic-bezier(.4,0,.2,1) forwards; }
@keyframes gd-glint { to { left: 120% } }
.gd-swirl { left: -10%; top: 30%; width: 120%; height: 150%; transform-origin: 50% 0; animation: gd-swirl .55s ease-in forwards; }
@keyframes gd-swirl { 0% { transform: none } 100% { transform: rotate(200deg) scale(.1); opacity: 0 } }

/* batman: glider wings */
.gd-wings { left: -75%; top: 18%; width: 250%; height: 70%; transform-origin: 50% 30%;
  animation: gd-spread .24s cubic-bezier(.2,.9,.3,1) both, gd-flap .36s .24s ease-in-out infinite alternate; }
@keyframes gd-spread { from { transform: scaleX(0) } to { transform: scaleX(1) } }
@keyframes gd-flap { from { transform: scaleY(1) } to { transform: scaleY(.8) translateY(-3%) } }
.gd-signal { left: -60%; top: -45%; width: 220%; height: 150%; animation: gd-signal 1.2s cubic-bezier(.2,.8,.3,1) forwards; }
@keyframes gd-signal { 0% { transform: scale(.2); opacity: 0 } 25% { opacity: .95 } 100% { transform: scale(1.08); opacity: 0 } }

/* spider: web line */
.gd-web { left: 47%; top: -520%; width: 6%; height: 540%; transform-origin: 50% 100%; animation: gd-shoot .18s ease-out both; }
@keyframes gd-shoot { from { transform: scaleY(0) } to { transform: scaleY(1) } }
.gd-splat { left: -45%; top: -45%; width: 190%; height: 190%; animation: gd-splat 1.2s cubic-bezier(.2,.9,.3,1) forwards; }
@keyframes gd-splat { 0% { transform: scale(.2) rotate(-20deg); opacity: 0 } 20% { transform: scale(1) rotate(0); opacity: .95 } 75% { opacity: .9 } 100% { opacity: 0 } }

/* joker: balloons and card */
.gd-balloons { left: -5%; top: -175%; width: 110%; height: 190%; animation: gd-rise-in .3s cubic-bezier(.2,.9,.3,1) both; }
.gd-balloons .b { transform-box: fill-box; transform-origin: 50% 100%; animation: gd-bob .9s ease-in-out infinite alternate; }
.gd-balloons .b2 { animation-delay: -.3s } .gd-balloons .b3 { animation-delay: -.6s }
@keyframes gd-bob { from { transform: rotate(-5deg) } to { transform: rotate(6deg) translateY(-4%) } }
.gd-card { left: 72%; top: -30%; width: 48%; height: 66%; animation: gd-card 1.3s cubic-bezier(.2,.9,.3,1) forwards; }
@keyframes gd-card { 0% { transform: rotateY(90deg) scale(.4); opacity: 0 } 25% { transform: rotateY(0) scale(1.05) rotate(8deg); opacity: 1 }
  70% { transform: rotate(-4deg); opacity: 1 } 100% { transform: translate(60%, -70%) rotate(220deg) scale(.5); opacity: 0 } }

/* rocker: flying-V and lightning */
.gd-vee { left: -38%; top: 74%; width: 176%; height: 52%; animation: gd-rise-in .22s cubic-bezier(.2,.9,.3,1) both, gd-surf .5s .22s ease-in-out infinite alternate; }
@keyframes gd-surf { from { transform: rotate(-4deg) } to { transform: rotate(4deg) translateY(4%) } }
.gd-bolt { left: 80%; top: -110%; width: 46%; height: 170%; animation: gd-bolt .9s steps(1) forwards; }
@keyframes gd-bolt { 0% { opacity: 0 } 8% { opacity: 1 } 16% { opacity: .2 } 24% { opacity: 1 } 70% { opacity: 1 } 100% { opacity: 0 } }

/* cloud: wind puffs and rainbow */
.gd-puffs { left: -10%; top: 82%; width: 120%; height: 70%; }
.gd-puffs circle { animation: gd-puff .7s ease-out infinite; transform-box: fill-box; transform-origin: center; }
.gd-puffs circle:nth-child(2) { animation-delay: -.23s } .gd-puffs circle:nth-child(3) { animation-delay: -.46s }
@keyframes gd-puff { from { transform: translateY(0) scale(1); opacity: .9 } to { transform: translateY(70%) scale(.3); opacity: 0 } }
.gd-rainbow { left: -40%; top: -55%; width: 180%; height: 110%; animation: gd-fade 1.5s ease forwards; }
.gd-rainbow path { stroke-dasharray: 160; stroke-dashoffset: 160; animation: gd-draw .6s cubic-bezier(.4,0,.2,1) forwards; }
.gd-rainbow path:nth-child(2) { animation-delay: .06s } .gd-rainbow path:nth-child(3) { animation-delay: .12s } .gd-rainbow path:nth-child(4) { animation-delay: .18s }
@keyframes gd-draw { to { stroke-dashoffset: 0 } }
@keyframes gd-fade { 0%, 70% { opacity: 1 } 100% { opacity: 0 } }

/* default: jetpack and check */
.gd-pack { left: -30%; top: 40%; width: 160%; height: 95%; animation: gd-rise-in .22s cubic-bezier(.2,.9,.3,1) both; }
.gd-pack .flame { transform-origin: 50% 0; transform-box: fill-box; animation: gd-flick 70ms ease-in-out infinite alternate; }
.gd-pack .flame + .flame { animation-direction: alternate-reverse; }
.gd-check { left: 62%; top: -34%; width: 62%; height: 62%; animation: gd-fade 1.3s ease forwards; }
.gd-check circle { transform-box: fill-box; transform-origin: center; animation: gd-ring .5s cubic-bezier(.2,.9,.3,1) both; }
.gd-check path { stroke-dasharray: 40; stroke-dashoffset: 40; animation: gd-draw .35s .15s ease-out forwards; }
@keyframes gd-ring { from { transform: scale(.3); opacity: 0 } to { transform: none; opacity: 1 } }

@media (prefers-reduced-motion: reduce) { .gd, .gd * { animation-duration: .01s !important; animation-iteration-count: 1 !important; } }
`

const flame = (x, y, w, h) => `<g class="flame"><path d="M${x - w / 2} ${y} Q${x} ${y + h * 1.15} ${x + w / 2} ${y} Z" fill="url(#gdFl)"/>
  <path d="M${x - w / 4} ${y} Q${x} ${y + h * .55} ${x + w / 4} ${y} Z" fill="#fffbe8"/></g>`
const FLAME_GRAD = `<linearGradient id="gdFl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd76a"/><stop offset=".55" stop-color="#ff7a29" stop-opacity=".85"/><stop offset="1" stop-color="#ff4d14" stop-opacity="0"/></linearGradient>`

const ART = {
  rocket: `<svg viewBox="0 0 40 90"><defs>${FLAME_GRAD}<linearGradient id="gdRb" x1="0" x2="1"><stop offset="0" stop-color="#e9e6dc"/><stop offset=".45" stop-color="#fbfaf6"/><stop offset="1" stop-color="#cfcabb"/></linearGradient></defs>
    ${flame(20, 50, 13, 36)}
    <path d="M9 44 L2 54 L9 52 Z M31 44 L38 54 L31 52 Z" fill="#c4643f"/>
    <path d="M20 2 C29 10 31 24 30 50 L10 50 C9 24 11 10 20 2 Z" fill="url(#gdRb)" stroke="#8c8678" stroke-width="1"/>
    <path d="M12.5 14 C15 8 25 8 27.5 14 Z" fill="#d97757"/><circle cx="20" cy="26" r="4.6" fill="#2b2a27" stroke="#d97757" stroke-width="1.6"/>
    <rect x="12" y="46" width="16" height="4" rx="1" fill="#6f6a5e"/></svg>`,
  burst: `<svg viewBox="-50 -50 100 100"><g fill="#d97757">${Array.from({ length: 10 }, (_, i) =>
    `<path transform="rotate(${i * 36})" d="M-4.6 -12 L0 -48 L4.6 -12 Z" opacity="${i % 2 ? .7 : 1}"/>`).join('')}</g></svg>`,
  cape: `<svg viewBox="0 0 100 120" preserveAspectRatio="none"><defs><linearGradient id="gdCp" x1="0" x2="1"><stop offset="0" stop-color="#1d3d26"/><stop offset=".5" stop-color="#2f6b3c"/><stop offset="1" stop-color="#173220"/></linearGradient></defs>
    <path d="M30 0 Q50 6 70 0 L96 104 Q84 98 74 112 Q62 100 50 116 Q38 100 26 112 Q16 98 4 104 Z" fill="url(#gdCp)"/>
    <path d="M40 4 L34 108 M60 4 L66 108" stroke="#123019" stroke-width="2" opacity=".6"/></svg>`,
  capedrop: `<svg viewBox="0 0 100 120" preserveAspectRatio="none"><defs><linearGradient id="gdCd" x1="0" x2="1"><stop offset="0" stop-color="#173220"/><stop offset=".5" stop-color="#2f6b3c"/><stop offset="1" stop-color="#173220"/></linearGradient></defs>
    <path d="M8 2 Q50 -6 92 2 L98 110 Q86 104 76 116 Q63 104 50 118 Q37 104 24 116 Q14 104 2 110 Z" fill="url(#gdCd)"/>
    <path d="M28 4 L22 112 M50 2 L50 116 M72 4 L78 112" stroke="#0f2816" stroke-width="2.4" opacity=".55"/>
    <path d="M8 2 Q50 -6 92 2 L90 10 Q50 3 10 10 Z" fill="#b9c3bb" opacity=".8"/></svg>`,
  wings: `<svg viewBox="0 0 250 70"><path d="M125 18 C98 4 52 2 4 14 C14 22 18 32 16 44 C28 36 40 38 46 50 C54 40 68 40 76 52 C84 40 98 38 106 48 C110 36 116 26 125 24
    C134 26 140 36 144 48 C152 38 166 40 174 52 C182 40 196 40 204 50 C210 38 222 36 234 44 C232 32 236 22 246 14 C198 2 152 4 125 18 Z" fill="#14161c" stroke="#3a3f4b" stroke-width="1.2"/>
    <path d="M125 22 L60 18 M125 22 L190 18 M125 22 L92 40 M125 22 L158 40" stroke="#2c313b" stroke-width="1.4"/></svg>`,
  signal: `<svg viewBox="-110 -70 220 140"><ellipse rx="100" ry="62" fill="#f5e27a" opacity=".85"/><ellipse rx="100" ry="62" fill="none" stroke="#fff6bf" stroke-width="3"/>
    <path d="M0 -6 C-8 -22 -40 -26 -72 -14 C-60 -8 -58 2 -60 12 C-48 4 -36 8 -32 18 C-24 8 -12 10 -6 18 L0 8 L6 18 C12 10 24 8 32 18 C36 8 48 4 60 12 C58 2 60 -8 72 -14 C40 -26 8 -22 0 -6 Z M-6 -6 L-9 -18 L-3 -10 L3 -10 L9 -18 L6 -6 Z" fill="#14161c"/></svg>`,
  web: `<svg viewBox="0 0 6 100" preserveAspectRatio="none"><path d="M3 0 L3 100" stroke="#f3f5f8" stroke-width="1.3" vector-effect="non-scaling-stroke"/></svg>`,
  splat: `<svg viewBox="-50 -50 100 100" fill="none" stroke="#f3f5f8" stroke-width="1.2" opacity=".95">${Array.from({ length: 8 }, (_, i) =>
    `<path transform="rotate(${i * 45})" d="M0 0 L0 -48"/>`).join('')}${[14, 26, 38].map(r => `<path d="${Array.from({ length: 9 }, (_, i) => {
      const a = (i % 8) * Math.PI / 4 - Math.PI / 2, b = ((i % 8) + .5) * Math.PI / 4 - Math.PI / 2
      return (i ? `Q${(Math.cos(b) * r * .78).toFixed(1)} ${(Math.sin(b) * r * .78).toFixed(1)} ` : 'M') + `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`
    }).join(' ')}"/>`).join('')}</svg>`,
  balloons: `<svg viewBox="0 0 110 190">
    <path d="M55 188 L30 70 M55 188 L56 60 M55 188 L82 74" stroke="#d8d4e6" stroke-width="1.2" fill="none"/>
    <g class="b"><ellipse cx="30" cy="44" rx="22" ry="27" fill="#6b2d8f"/><ellipse cx="22" cy="34" rx="5" ry="8" fill="#fff" opacity=".25"/><path d="M27 70 L33 70 L30 75 Z" fill="#4f1f6b"/></g>
    <g class="b b2"><ellipse cx="56" cy="32" rx="22" ry="27" fill="#3fa34d"/><ellipse cx="48" cy="22" rx="5" ry="8" fill="#fff" opacity=".25"/><path d="M53 58 L59 58 L56 63 Z" fill="#2c7a37"/></g>
    <g class="b b3"><ellipse cx="82" cy="48" rx="20" ry="25" fill="#8e3fb8"/><ellipse cx="75" cy="39" rx="4.5" ry="7" fill="#fff" opacity=".25"/><path d="M79 72 L85 72 L82 77 Z" fill="#6b2d8f"/></g></svg>`,
  card: `<svg viewBox="0 0 48 66"><rect x="1" y="1" width="46" height="64" rx="5" fill="#fbfaf7" stroke="#2a2233" stroke-width="1.5"/>
    <text x="6" y="15" font-family="Georgia, serif" font-weight="700" font-size="12" fill="#6b2d8f">J</text>
    <text x="42" y="58" font-family="Georgia, serif" font-weight="700" font-size="12" fill="#6b2d8f" text-anchor="end" transform="rotate(180 38 54)">J</text>
    <path d="M24 20 L32 33 L24 46 L16 33 Z" fill="#3fa34d"/><path d="M24 26 L28 33 L24 40 L20 33 Z" fill="#6b2d8f"/></svg>`,
  vee: `<svg viewBox="0 0 176 52"><path d="M10 6 L96 22 L96 30 L10 46 L22 26 Z" fill="#c8102e" stroke="#5c0614" stroke-width="1.5"/>
    <path d="M22 26 L96 26" stroke="#f1d9a8" stroke-width="1"/><rect x="94" y="23" width="70" height="6" rx="2" fill="#3b2a1a"/>
    <rect x="160" y="19" width="14" height="14" rx="3" fill="#1d1d1d"/>${[0, 1, 2].map(i => `<path d="M${-30 + i * 6} ${18 + i * 8} L${-6 + i * 6} ${18 + i * 8}" stroke="#ffffff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>`).join('')}</svg>`,
  bolt: `<svg viewBox="0 0 46 170"><path d="M30 0 L8 78 L24 78 L10 170 L40 64 L24 64 L38 0 Z" fill="#ffe14d" stroke="#fff7c2" stroke-width="2"/></svg>`,
  puffs: `<svg viewBox="0 0 120 70"><circle cx="34" cy="14" r="10" fill="#cfdcf3" stroke="#8fa3c4" stroke-width="1.5"/><circle cx="60" cy="18" r="12" fill="#dde7f8" stroke="#8fa3c4" stroke-width="1.5"/><circle cx="86" cy="12" r="9" fill="#c4d3ee" stroke="#8fa3c4" stroke-width="1.5"/></svg>`,
  rainbow: `<svg viewBox="0 0 180 110" fill="none" stroke-linecap="round" stroke-width="7">
    <path d="M12 104 A78 78 0 0 1 168 104" stroke="#ff6b6b" pathLength="160"/><path d="M20 104 A70 70 0 0 1 160 104" stroke="#ffc65c" pathLength="160"/>
    <path d="M28 104 A62 62 0 0 1 152 104" stroke="#7fd47a" pathLength="160"/><path d="M36 104 A54 54 0 0 1 144 104" stroke="#6cb6f2" pathLength="160"/></svg>`,
  pack: `<svg viewBox="0 0 72 85"><defs>${FLAME_GRAD}<linearGradient id="gdTk" x1="0" x2="1"><stop offset="0" stop-color="#8d96a3"/><stop offset=".45" stop-color="#e8edf2"/><stop offset="1" stop-color="#7d8692"/></linearGradient></defs>
    ${flame(18, 44, 11, 30)}${flame(54, 44, 11, 30)}
    <rect x="8" y="4" width="20" height="40" rx="9" fill="url(#gdTk)" stroke="#545b66"/><rect x="44" y="4" width="20" height="40" rx="9" fill="url(#gdTk)" stroke="#545b66"/>
    <rect x="26" y="14" width="20" height="10" rx="3" fill="#3d434c"/></svg>`,
  check: `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#2e9d62"/><path d="M11 20.5 L17.5 27 L29 14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
}

// personality -> { fly: [[class, art, layer]], done: [[class, art, layer]] }
const KIT = {
  claude: { fly: [['gd-rocket', 'rocket', 'back']], done: [['gd-burst', 'burst', 'back']] },
  doom: { fly: [['gd-capedrop', 'capedrop', 'front'], ['gd-cape', 'cape', 'back']], done: [['gd-glint', '', 'front']], swirl: true },
  batman: { fly: [['gd-wings', 'wings', 'back']], done: [['gd-signal', 'signal', 'back']] },
  spider: { fly: [['gd-web', 'web', 'back']], done: [['gd-splat', 'splat', 'back']] },
  joker: { fly: [['gd-balloons', 'balloons', 'back']], done: [['gd-card', 'card', 'front']] },
  rocker: { fly: [['gd-vee', 'vee', 'back']], done: [['gd-bolt', 'bolt', 'front']] },
  cloud: { fly: [['gd-puffs', 'puffs', 'back']], done: [['gd-rainbow', 'rainbow', 'back']] },
  buddy: { fly: [['gd-pack', 'pack', 'back']], done: [['gd-check', 'check', 'front']] },
}

let head = null, flying = []
function layer([cls, art, where], life) {
  const el = document.createElement('div')
  el.className = `gd ${where} ${cls}`
  if (art) el.innerHTML = ART[art]
  head.appendChild(el)
  if (life) setTimeout(() => el.remove(), life)
  return el
}
export function initGadgets(headEl) {
  head = headEl
  if (!document.getElementById('gd-css')) { const s = document.createElement('style'); s.id = 'gd-css'; s.textContent = CSS; document.head.appendChild(s) }
}
export function flyStart(pers) {
  if (flying.length) return
  const kit = KIT[pers] || KIT.buddy
  flying = kit.fly.map(l => layer(l, l[0] === 'gd-capedrop' ? 700 : 0))
}
export function flyEnd(pers) {
  const kit = KIT[pers] || KIT.buddy
  for (const el of flying) {
    if (!el.isConnected) continue
    if (kit.swirl && el.classList.contains('gd-cape')) { el.style.animation = 'none'; el.classList.add('gd-swirl'); setTimeout(() => el.remove(), 560) }
    else { el.classList.add('out'); setTimeout(() => el.remove(), 270) }
  }
  flying = []
}
export function finish(pers) {
  const kit = KIT[pers] || KIT.buddy
  flyEnd(pers)
  for (const l of kit.done) layer(l, 1600)
}
