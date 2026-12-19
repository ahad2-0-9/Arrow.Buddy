// Hand-drawn heads: detailed SVG characters with the same controls as the 3D engine avatar
// (setState / setLookAt / poke / destroy), so the overlay, personalities and Head Maker treat them alike.
//
// Each character is drawn in layers inside a 200×200 box centred on the head (y up = negative):
//   back (hair behind, ears) · face · features (eyes, brows, mouth — slide most with the gaze) · front (fringe, hat)
// Looking around shifts the layers by different amounts → a soft 3D turn without any clipping.

import { createModelHead } from './model.js'

const NS = 'http://www.w3.org/2000/svg'
const INK = '#111114'

// ---------- mood → expression ----------
// eye: open | happy | closed | wide | narrow     brow: neutral | up | angry | sad
// mouth: rest (the character's own resting mouth) | smile | grin | laugh | o | frown | flat
const MOODS = {
  idle:      { eye: 'open',   brow: 'neutral', mouth: 'rest' },
  happy:     { eye: 'happy',  brow: 'up',      mouth: 'grin' },
  excited:   { eye: 'wide',   brow: 'up',      mouth: 'laugh' },
  proud:     { eye: 'happy',  brow: 'neutral', mouth: 'smile' },
  laughing:  { eye: 'happy',  brow: 'up',      mouth: 'laugh' },
  playful:   { eye: 'happy',  brow: 'up',      mouth: 'grin' },
  humming:   { eye: 'happy',  brow: 'neutral', mouth: 'o' },
  curious:   { eye: 'open',   brow: 'up',      mouth: 'flat' },
  suspicious:{ eye: 'narrow', brow: 'angry',   mouth: 'flat' },
  angry:     { eye: 'narrow', brow: 'angry',   mouth: 'frown' },
  surprised: { eye: 'wide',   brow: 'up',      mouth: 'o' },
  scared:    { eye: 'wide',   brow: 'sad',     mouth: 'o' },
  dragging:  { eye: 'wide',   brow: 'up',      mouth: 'o' },
  waking:    { eye: 'wide',   brow: 'up',      mouth: 'o' },
  confused:  { eye: 'open',   brow: 'sad',     mouth: 'flat' },
  sad:       { eye: 'open',   brow: 'sad',     mouth: 'frown' },
  shy:       { eye: 'happy',  brow: 'sad',     mouth: 'smile' },
  drowsy:    { eye: 'narrow', brow: 'neutral', mouth: 'flat' },
  sleeping:  { eye: 'closed', brow: 'neutral', mouth: 'flat' },
}

// ---------- small drawing helpers ----------
const P = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`
const L = (d, color = INK, w = 4, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`
const mirror = s => `<g transform="scale(-1,1)">${s}</g>`
// mahdi: art drawn in its source pixels, head centred on (367,460)
const MG = s => `<g transform="scale(0.45) translate(-367,-460)">${s}</g>`
const MHAIR = f => `<path d="M175,440 L263,265 L367,322 L472,265 L560,440 L520,612 L215,612 Z" fill="${INK}" filter="url(#${f})"/>`
const MEAR = `<path d="M206,452 L176,490 L214,556 L242,556 L242,462 Z" fill="#fff" stroke="${INK}" stroke-width="9" stroke-linejoin="miter"/>` +
  `<path d="M194,488 L206,474 L220,474 M210,486 L216,498" fill="none" stroke="${INK}" stroke-width="8"/>`
let filterSeq = 0

/** classic cartoon eyes at ±x,y; pupils shift a little with the gaze (feature layer already moves) */
function cartoonEyes(e, { x = 24, y = -6, r = 9, white = false, color = INK } = {}) {
  let one
  switch (e.eye) {
    case 'happy':  one = L(`M${-x - r},${y + 3} Q${-x},${y - r - 2} ${-x + r},${y + 3}`, color, 4.5); break
    case 'closed': one = L(`M${-x - r},${y} Q${-x},${y + 6} ${-x + r},${y}`, color, 4.5); break
    case 'narrow': one = `<path d="M${-x - r - 1},${y - 1} L${-x + r + 1},${y - 1} Q${-x},${y + r} ${-x - r - 1},${y - 1}Z" fill="${color}"/>`; break
    case 'wide':   one = (white ? `<circle cx="${-x}" cy="${y}" r="${r + 5}" fill="#fff" stroke="${INK}" stroke-width="3"/>` : '') +
                         `<ellipse cx="${-x}" cy="${y}" rx="${r - 1}" ry="${r + 2}" fill="${color}"/><circle cx="${-x - 3}" cy="${y - 4}" r="2.6" fill="#fff"/>`; break
    default:       one = `<ellipse cx="${-x}" cy="${y}" rx="${r - 2}" ry="${r}" fill="${color}"/><circle cx="${-x - 2.5}" cy="${y - 3.5}" r="2.4" fill="#fff"/>`
  }
  return one + mirror(one)
}

// =====================================================================
// the characters
// =====================================================================

// ---------- Mahdi's faces: deadpan, angular, all ink ----------
// He never grins wide or gapes: joy is a smug squint, shock is pinprick pupils, anger is a lower lid.
// lid: how far the upper lid band comes down (0 open .. 40 nearly shut), slant: + drops the inner corner (glare),
// - drops the outer corner (sad). pupil: half | dot | big | none. squint: lower-lid bar (smug).
// bo/bi: brow outer/inner end offsets (negative = up). r: overrides for the right side (asymmetry).
const MF = {
  idle:      { lid: 16, slant: 2,  pupil: 'half', bo: 0,   bi: 0,   mouth: 'smirk' },
  happy:     { lid: 14, slant: 0,  pupil: 'half', squint: 1, bo: -8, bi: -14, mouth: 'smug' },
  proud:     { lid: 20, slant: 0,  pupil: 'half', squint: 1, bo: -4, bi: -8, mouth: 'smug' },
  playful:   { lid: 12, slant: -2, pupil: 'half', squint: 1, bo: -10, bi: -16, mouth: 'smug', r: { bo: 2, bi: 4 } },
  excited:   { lid: 4,  slant: 0,  pupil: 'big',  bo: -14, bi: -24, mouth: 'open' },
  laughing:  { closed: 'up',                      bo: -12, bi: -20, mouth: 'open' },
  humming:   { lid: 24, slant: 0,  pupil: 'half', bo: -4,  bi: -6,  mouth: 'hum' },
  curious:   { lid: 10, slant: 0,  pupil: 'half', bo: -2,  bi: -4,  mouth: 'flat', r: { bo: -18, bi: -26, lid: 4 } },
  suspicious:{ lid: 26, slant: 8,  pupil: 'half', bo: 4,   bi: 8,   mouth: 'smirk' },
  angry:     { lid: 22, slant: 14, pupil: 'half', bo: 2,   bi: 14,  mouth: 'tight' },
  surprised: { lid: 0,  slant: 0,  pupil: 'dot',  bo: -20, bi: -30, mouth: 'o' },
  waking:    { lid: 6,  slant: 0,  pupil: 'dot',  bo: -14, bi: -20, mouth: 'flat' },
  dragging:  { lid: 2,  slant: 0,  pupil: 'dot',  bo: -16, bi: -24, mouth: 'o' },
  scared:    { lid: 0,  slant: -4, pupil: 'dot',  bo: -8,  bi: -34, mouth: 'zig' },
  confused:  { lid: 12, slant: 0,  pupil: 'half', bo: 0,   bi: 4,   mouth: 'zig', r: { bo: -16, bi: -24, lid: 4 } },
  sad:       { lid: 20, slant: -8, pupil: 'half', bo: 6,   bi: -22, mouth: 'down' },
  shy:       { lid: 22, slant: -2, pupil: 'half', bo: -4,  bi: -12, mouth: 'flat', blush: 1 },
  drowsy:    { lid: 32, slant: -2, pupil: 'half', bo: 4,   bi: 2,   mouth: 'flat' },
  sleeping:  { closed: 'flat',                    bo: 4,   bi: 4,   mouth: 'flat' },
}
const MMOUTH = {
  smirk: 'M330,601 L346,582 L390,582',
  smug:  'M332,592 L372,592 L394,574',
  flat:  'M338,588 L396,588',
  tight: 'M340,592 L356,584 L378,584 L394,592',
  down:  'M336,600 L352,588 L384,588 L398,600',
  zig:   'M332,592 L346,582 L360,594 L374,582 L388,594 L400,586',
  hum:   null, open: null, o: null,
}
function mahdiEye(f, blink) {
  const lx = y => 255 + 17 * (y - 497) / 53, rx = y => 358 - 12 * (y - 497) / 53
  let s = '<path d="M255,497 L358,497 L346,550 L272,550 Z" fill="#fff" stroke="' + INK + '" stroke-width="9" stroke-linejoin="miter"/>'
  const closed = blink ? 'flat' : f.closed
  if (closed === 'up') return s + '<path d="M274,536 L306,514 L340,536" fill="none" stroke="' + INK + '" stroke-width="10" stroke-linejoin="miter"/>'
  if (closed) return s + '<path d="M258,500 L356,500 L350,526 L266,526 Z" fill="' + INK + '"/>'
  const yo = 497 + f.lid - f.slant / 2, yi = 497 + f.lid + f.slant / 2          // outer (left) and inner (right) lid edge
  const lidBot = Math.max(yo, yi)
  if (f.lid > 0) s += '<path d="M255,497 L358,497 L' + rx(yi).toFixed(1) + ',' + yi + ' L' + lx(yo).toFixed(1) + ',' + yo + ' Z" fill="' + INK + '"/>'
  const top = Math.max(497, (yo + yi) / 2)
  if (f.pupil === 'half') s += '<path d="M295,' + top + ' L321,' + top + ' L319,' + Math.min(top + 17, 544) + ' L297,' + Math.min(top + 17, 544) + ' Z" fill="' + INK + '"/>'
  if (f.pupil === 'big') s += '<rect x="293" y="' + Math.max(top + 2, 508) + '" width="28" height="28" fill="' + INK + '"/>'
  if (f.pupil === 'dot') s += '<rect x="302" y="517" width="12" height="12" fill="' + INK + '"/>'
  if (f.squint) s += '<path d="M268,550 L350,550 L344,538 L276,540 Z" fill="' + INK + '"/>'
  if (lidBot > 540) s += ''
  return s
}
function mahdiBrow(f) {
  const o = 434 + f.bo, i = 468 + f.bi
  return '<path d="M292,' + (o + 4) + ' L304,' + (o - 4) + ' L356,' + (i - 6) + ' L346,' + (i + 6) + ' Z" fill="' + INK + '"/>'
}
function mahdiFace(e, mood) {
  const base = MF[mood] || MF.idle, blink = e.eye === 'closed' && !base.closed
  const R = { ...base, ...(base.r || {}) }
  const side = f => mahdiBrow(f) + mahdiEye(f, blink)
  let m
  const mk = e.talk || base.mouth          // while he speaks, the talk frame wins over the mood's mouth
  const mp = MMOUTH[mk]
  if (mp) m = '<path d="' + mp + '" fill="none" stroke="' + INK + '" stroke-width="10" stroke-linejoin="miter"/>'
  else if (mk === 'open') m = '<path d="M336,580 L396,580 L384,604 L350,604 Z" fill="' + INK + '"/>'
  else if (mk === 'hum') m = '<rect x="358" y="582" width="16" height="12" fill="' + INK + '"/>'
  else m = '<path d="M356,578 L380,578 L384,604 L352,604 Z" fill="' + INK + '"/>'      // o: small square shock
  const blush = base.blush ? '<path d="M262,566 L272,556 M276,566 L286,556 M290,566 L300,556" stroke="' + INK + '" stroke-width="5"/>' : ''
  return MG(side(base) + blush + '<g transform="translate(734,0) scale(-1,1)">' + side(R) + blush + '</g>' + m)
}

const CHARACTERS = {
  // ---------------------------------------------------------------- Joker
  joker: {
    top: 0.5, rest: 'grin',
    back: () => {
      const hair = '#2a9b45'
      return P('M-70,14 C-92,-24 -84,-66 -56,-84 L-52,-100 -36,-86 -24,-104 -10,-88 4,-106 16,-88 32,-102 40,-84 58,-96 60,-76 C84,-62 94,-24 74,14 Z', hair) +
        P('M-68,8 m-8,0 a12,14 0 1,0 16,0 a12,14 0 1,0 -16,0', '#ecebe6') +   // ears
        mirror(P('M-68,8 m-8,0 a12,14 0 1,0 16,0 a12,14 0 1,0 -16,0', '#ecebe6'))
    },
    face: () =>
      P('M-60,-34 C-60,-70 60,-70 60,-34 L58,40 C54,72 28,80 0,80 C-28,80 -54,72 -58,40 Z', '#f4f4f1') +
      L('M-44,20 C-50,34 -46,48 -38,56', '#c7c7cc', 3) + L('M44,20 C50,34 46,48 38,56', '#c7c7cc', 3) +   // smile lines
      L('M-48,6 l8,4 M-50,14 l8,2', '#c7c7cc', 2.5) + L('M48,6 l-8,4 M50,14 l-8,2', '#c7c7cc', 2.5),   // crow's feet
    features: e => {
      const brow = { neutral: 6, up: 2, angry: 14, sad: -8 }[e.brow]
      const browD = `M-40,${-24 - brow * 0.2} L-12,${-24 + brow * 0.6} L-14,${-18 + brow * 0.6} L-38,${-18 - brow * 0.2}Z`
      const shadow = '<ellipse cx="-24" cy="-4" rx="16" ry="12" fill="#d3d3d9"/><ellipse cx="24" cy="-4" rx="16" ry="12" fill="#d3d3d9"/>'
      const mouth = e.mouth === 'rest' ? 'grin' : e.mouth
      let m
      if (mouth === 'grin' || mouth === 'smile' || mouth === 'laugh') {
        const open = mouth === 'laugh' ? 14 : mouth === 'smile' ? -4 : 6
        m = P(`M-42,24 Q0,${44 + open} 42,24 Q34,${58 + open} 0,${62 + open} Q-34,${58 + open} -42,24Z`, '#c4262f') +
            `<path d="M-34,30 Q0,${46 + open} 34,30 Q28,${42 + open} 0,${48 + open} Q-28,${42 + open} -34,30Z" fill="#f5df6b"/>` +
            L(`M-18,${36 + open * 0.5} l1,${8 + open * 0.3} M0,${38 + open * 0.6} l0,${8 + open * 0.4} M18,${36 + open * 0.5} l-1,${8 + open * 0.3}`, '#b89c2c', 2) +
            (mouth === 'laugh' ? `<path d="M-20,${50 + open * 0.7} Q0,${60 + open} 20,${50 + open * 0.7}Z" fill="#7a1018"/>` : '')
      } else if (mouth === 'o') m = P('M-10,44 a10,12 0 1,0 20,0 a10,12 0 1,0 -20,0', '#7a1018')
      else if (mouth === 'frown') m = L('M-26,54 Q0,38 26,54', '#c4262f', 6)
      else m = L('M-24,48 Q0,52 24,46', '#c4262f', 6)
      return shadow + cartoonEyes(e, { x: 24, y: -4, r: 9 }) +
        P(browD, '#2a9b45') + mirror(P(browD, '#2a9b45')) + m
    },
    front: () => P('M-62,-38 C-56,-82 -12,-96 22,-88 C54,-80 70,-58 62,-36 C52,-54 34,-62 14,-56 C-6,-68 -38,-60 -62,-38 Z', '#33ac52') +
      L('M-30,-62 C-20,-76 0,-82 20,-78 M-10,-58 C0,-70 20,-74 40,-68', '#1d7a37', 3),
  },

  // ---------------------------------------------------------------- Batman
  batman: {
    top: 0.5, rest: 'frown', noBlinkWhite: true,
    back: () => '',
    face: () =>
      // cowl with ears, then the skin opening around mouth + chin
      P('M-66,-22 L-60,-100 L-34,-58 L34,-58 L60,-100 L66,-22 C74,20 68,58 48,76 L-48,76 C-68,58 -74,20 -66,-22 Z', '#25252c') +
      '<path d="M-52,-40 L-50,-80 L-38,-58 Z" fill="#3c3c47"/>' +                           // sheen on the left ear
      L('M-56,-30 C-60,0 -56,28 -50,40', '#3c3c47', 5) +
      P('M-44,24 C-28,32 -12,28 0,36 C12,28 28,32 44,24 L46,58 C36,80 -36,80 -46,58 Z', '#d99a6a') +
      L('M-8,-16 L0,28 L8,-16', '#3c3c47', 3),                                               // nose ridge
    features: e => {
      const t = { neutral: 0, up: -6, angry: 8, sad: -10 }[e.brow]
      let eye
      switch (e.eye) {
        case 'closed': eye = L('M-46,-6 L-16,-2', '#f2f2f2', 3); break
        case 'happy':  eye = `<path d="M-46,-2 Q-31,-16 -16,-2 Q-31,-8 -46,-2Z" fill="#f2f2f2"/>`; break
        case 'narrow': eye = `<path d="M-46,${-10 + t * 0.3} L-16,${-4 + t} L-18,0 L-44,-2Z" fill="#f2f2f2"/>`; break
        case 'wide':   eye = `<path d="M-46,${-16 + t * 0.3} L-16,${-10 + t} L-18,6 L-44,4Z" fill="#f2f2f2"/>`; break
        default:       eye = `<path d="M-46,${-13 + t * 0.3} L-16,${-7 + t} L-18,2 L-44,0Z" fill="#f2f2f2"/>`
      }
      const ridge = L(`M-50,${-20 + t * 0.2} L-14,${-14 + t}`, '#4a4a56', 3)
      const mouth = e.mouth === 'rest' ? 'frown' : e.mouth
      const m = {
        frown: L('M-16,58 Q0,50 16,58', INK, 4), flat: L('M-14,56 L14,56', INK, 4),
        smile: L('M-14,52 Q0,60 14,52', INK, 4), grin: L('M-16,52 Q0,64 16,52', INK, 4),
        laugh: P('M-16,50 Q0,70 16,50 Z', '#6a1a1a'), o: P('M-7,56 a7,7 0 1,0 14,0 a7,7 0 1,0 -14,0', '#6a1a1a'),
      }[mouth]
      return eye + mirror(eye) + ridge + mirror(ridge) + m
    },
    front: () => '',
  },

  // ---------------------------------------------------------------- Mahdi (ink-print head, by mahdi)
  // traced from a three-view turnaround: front, side, back. Drawn in the art's own pixel space
  // (head centred on 367,460) and scaled into the box; black fills get a worn print texture.
  mahdi: {
    talk: ['open', 'o', 'hum', 'open', 'flat'],   // his own blocky ink mouths, cartoon-style flaps
    top: 0.5, hiddenEyes: false,
    defs: id => `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%">
        <feTurbulence type="fractalNoise" baseFrequency="0.07 0.22" numOctaves="4" seed="7" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  16 0 0 0 -11.6" result="m"/>
        <feFlood flood-color="#ffffff" result="w"/>
        <feComposite in="w" in2="m" operator="in" result="s"/>
        <feComposite in="s" in2="SourceAlpha" operator="in" result="sc"/>
        <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="sc"/></feMerge></filter>`,
    back: f => MG(MHAIR(f) + MEAR + `<g transform="translate(734,0) scale(-1,1)">${MEAR}</g>`),
    face: () => MG(`<path d="M240,400 L240,590 L321,655 L413,655 L496,590 L496,400 Z" fill="#fff" stroke="${INK}" stroke-width="9" stroke-linejoin="miter"/>`),
    features: (e, mood) => mahdiFace(e, mood),
    // the fringe sits over the face's top edge
    front: f => MG(`<path d="M175,440 L263,265 L367,322 L472,265 L560,440 L520,450 L496,470 L462,420 L367,396 L272,418 L240,462 L214,450 Z" fill="${INK}" filter="url(#${f})"/>`),
    views: {
      side: f => MG(
        `<path d="M240,492 L320,478 L415,452 L442,478 L372,556 L345,612 L305,655 L240,655 Z" fill="#fff" stroke="${INK}" stroke-width="9" stroke-linejoin="miter"/>` +
        `<path d="M155,378 L430,265 L592,420 L525,612 L338,612 L372,556 L442,478 L415,452 L320,478 L145,497 L196,440 Z" fill="${INK}" filter="url(#${f})"/>` +
        `<path d="M236,497 L320,497 L300,550 L245,550 Z" fill="#fff" stroke="${INK}" stroke-width="9" stroke-linejoin="miter"/>` +
        `<path d="M244,512 Q270,500 296,512" fill="none" stroke="${INK}" stroke-width="9"/>` +
        `<path d="M384,492 L398,478 L414,492" fill="none" stroke="${INK}" stroke-width="8"/>` +
        `<path d="M240,578 L258,578 M358,556 L386,556" stroke="${INK}" stroke-width="9"/>`),
      back: f => MG(
        MEAR + `<g transform="translate(734,0) scale(-1,1)">${MEAR}</g>` +
        `<path d="M290,612 L322,655 L413,655 L445,612" fill="none" stroke="${INK}" stroke-width="9" stroke-linejoin="miter"/>` +
        MHAIR(f)),
    },
  },

  // ---------------------------------------------------------------- Spider-Man
  spider: {
    top: 0.42, rest: 'none',
    back: () => '',
    face: () => {
      const head = 'M0,-80 C44,-80 70,-48 70,-6 C70,46 40,80 0,80 C-40,80 -70,46 -70,-6 C-70,-48 -44,-80 0,-80 Z'
      // web: lines from a point between the eyes + three sagging rings, clipped to the head
      const cx = 0, cy = 2, ang = [-90, -60, -30, 0, 30, 60, 90, 120, 150, 180, 210, 240]
      const pt = (a, r) => [cx + Math.cos(a * Math.PI / 180) * r, cy + Math.sin(a * Math.PI / 180) * r * 1.08]
      let web = ''
      for (const a of ang) { const [x, y] = pt(a, 110); web += `M${cx},${cy} L${x.toFixed(1)},${y.toFixed(1)} ` }
      for (const r of [26, 50, 74]) {
        ang.forEach((a, i) => {
          const b = ang[(i + 1) % ang.length], [x1, y1] = pt(a, r), [x2, y2] = pt(b, r), [mx, my] = pt((a + b) / 2 + (b < a ? 180 : 0), r * 0.86)
          web += `M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} `
        })
      }
      return `<defs><clipPath id="sp-clip"><path d="${head}"/></clipPath></defs>` +
        P(head, '#d4222c') +
        `<g clip-path="url(#sp-clip)">${L(web, '#5a0c12', 2.2)}<path d="M-50,-60 C-30,-76 10,-78 30,-70" fill="none" stroke="#ff6b6b" stroke-width="5" stroke-linecap="round" opacity=".45"/></g>`
    },
    features: e => {
      // the big lenses: shape changes with the expression; "brows" tilt the lenses
      const tilt = { neutral: 0, up: -6, angry: 12, sad: -14 }[e.brow]
      const sy = { open: 1, wide: 1.18, happy: 0.72, narrow: 0.6, closed: 0.12 }[e.eye]
      const lens = 'M-10,-2 C-14,-34 -46,-46 -58,-28 C-66,-12 -46,10 -10,-2 Z'
      const one = `<g transform="translate(-34,-14) rotate(${tilt}) scale(1,${sy}) translate(34,14)">` +
        `<path d="${lens}" fill="#f7f5fb" stroke="${INK}" stroke-width="8" stroke-linejoin="round"/>` +
        (e.eye === 'happy' ? `<path d="M-60,-8 Q-34,-26 -8,-8 L-8,6 L-60,6Z" fill="#d4222c"/>` : '') + `</g>`
      let m = ''
      if (e.mouth === 'o') m = `<ellipse cx="0" cy="48" rx="7" ry="8" fill="#7a0d14" opacity=".75"/>`
      if (e.mouth === 'laugh' || e.mouth === 'grin') m = L('M-14,44 Q0,56 14,44', '#7a0d14', 4, 'opacity=".75"')
      return one + mirror(one) + m
    },
    front: () => '',
  },

  // ---------------------------------------------------------------- Flag Bandana
  bandana: {
    top: 0.52, rest: 'flat', hiddenEyes: true,
    back: () =>
      // long black hair falling past the jaw on both sides
      P('M-70,-30 C-90,20 -86,70 -78,98 L-66,84 L-62,100 L-50,82 L-44,98 L-36,70 L36,70 L44,98 L50,82 L62,100 L66,84 L78,98 C86,70 90,20 70,-30 Z', '#141418'),
    face: () =>
      P('M-54,-30 C-54,-62 54,-62 54,-30 L52,38 C48,68 26,76 0,76 C-26,76 -48,68 -52,38 Z', '#e9b27c') +
      L('M30,26 L42,40 M32,40 L42,28', '#a5583a', 3) +                                                  // cheek scar
      // side locks over the edges of the face
      P('M-58,-34 C-70,0 -66,40 -56,72 L-48,46 C-46,16 -46,-6 -42,-30 Z', '#141418') +
      mirror(P('M-58,-34 C-70,0 -66,40 -56,72 L-48,46 C-46,16 -46,-6 -42,-30 Z', '#141418')),
    features: e => {
      const drop = e.eye === 'wide' ? 9 : e.eye === 'happy' ? -3 : 0            // shades slide down when surprised
      const eyesBehind = e.eye === 'wide' ? cartoonEyes({ eye: 'open' }, { x: 24, y: -10, r: 6 }) : ''
      const shades = `<g transform="translate(0,${drop})">` +
        P('M-50,-6 C-50,-12 -46,-14 -40,-14 L-10,-14 C-6,-14 -4,-12 -4,-8 L-6,10 C-7,16 -10,18 -16,18 L-40,18 C-46,18 -50,14 -50,8 Z', '#0d0d10') +
        mirror(P('M-50,-6 C-50,-12 -46,-14 -40,-14 L-10,-14 C-6,-14 -4,-12 -4,-8 L-6,10 C-7,16 -10,18 -16,18 L-40,18 C-46,18 -50,14 -50,8 Z', '#0d0d10')) +
        L('M-4,-8 Q0,-11 4,-8', INK, 4) + L('M-40,-8 L-30,-8', '#5c5c66', 3) + L('M16,-8 L24,-8', '#5c5c66', 3) + '</g>'
      const mouth = e.mouth === 'rest' ? 'flat' : e.mouth
      const m = {
        flat: L('M-14,50 L14,50', '#6b3a28', 4), frown: L('M-14,54 Q0,46 14,54', '#6b3a28', 4),
        smile: L('M-16,48 Q0,58 16,48', '#6b3a28', 4), grin: P('M-18,46 Q0,64 18,46 Z', '#fff'),
        laugh: P('M-18,46 Q0,68 18,46 Z', '#7a2a22'), o: P('M-6,50 a6,7 0 1,0 12,0 a6,7 0 1,0 -12,0', '#7a2a22'),
      }[mouth]
      return eyesBehind + shades + m
    },
    front: () => {
      // bandana: stars on blue (left), red & white stripes (right), knot tails; jagged fringe under it
      const cap = 'M-64,-26 C-70,-84 -30,-104 0,-104 C40,-104 74,-82 66,-26 C40,-40 -40,-40 -64,-26 Z'
      let stars = ''
      for (const [x, y] of [[-48, -50], [-34, -70], [-20, -52], [-40, -86], [-14, -84], [-28, -38]])
        stars += `<path transform="translate(${x},${y}) scale(.9)" d="M0,-6 L1.8,-1.9 6,-1.9 2.6,0.8 3.8,5 0,2.5 -3.8,5 -2.6,0.8 -6,-1.9 -1.8,-1.9Z" fill="#fff"/>`
      let stripes = ''
      for (let i = 0; i < 8; i++) stripes += `<rect x="-6" y="${-106 + i * 10}" width="80" height="5" fill="#f4f4f4" transform="rotate(-14 0 -60)"/>`
      return P('M-60,-30 L-50,-8 -42,-26 -32,-4 -22,-24 -12,-2 -2,-24 8,-4 18,-24 28,-2 38,-24 48,-6 58,-30 C40,-38 -40,-38 -60,-30 Z', '#141418') +
        `<defs><clipPath id="bd-clip"><path d="${cap}"/></clipPath></defs>` +
        `<g clip-path="url(#bd-clip)"><rect x="-80" y="-110" width="160" height="90" fill="#c8202f"/>${stripes}` +
        `<path d="M-80,-110 L-4,-110 L-10,-20 L-80,-20 Z" fill="#2c4aa3"/>${stars}</g>` +
        L(cap, INK, 4) +
        P('M58,-70 L86,-84 L80,-62 Z', '#c8202f') + P('M60,-62 L90,-56 L74,-44 Z', '#f4f4f4')       // knot tails
    },
  },

}

// =====================================================================
// the controller
// =====================================================================
export const DRAWN = Object.fromEntries(Object.entries(CHARACTERS).map(([k, c]) => [k, { top: c.top }]))

export function createDrawnHead(target, { kind, size = 120, state = 'idle' } = {}) {
  const host = typeof target === 'string' ? document.querySelector(target) : target
  const ch = CHARACTERS[kind] || CHARACTERS.joker
  const wrap = document.createElement('span')
  wrap.className = 'bs-avatar drawn-head'
  wrap.style.cssText = `display:block;width:${size}px;height:${size}px;transform-origin:50% 55%;will-change:transform`
  wrap.innerHTML = `<svg xmlns="${NS}" viewBox="-100 -100 200 200" width="${size}" height="${size}" style="overflow:visible">
      <defs></defs><g class="b"></g><g class="f"></g><g class="x"></g><g class="t"></g><g class="v"></g></svg>`
  host.append(wrap)
  const [gb, gf, gx, gt, gv] = ['b', 'f', 'x', 't', 'v'].map(c => wrap.querySelector('g.' + c))
  const fid = 'ink' + (++filterSeq)
  if (ch.defs) wrap.querySelector('defs').innerHTML = ch.defs(fid)
  gb.innerHTML = ch.back(fid); gf.innerHTML = ch.face(fid); gt.innerHTML = ch.front(fid)
  // turnaround views (front · side · back): shown when moving fast sideways, flying away, or spinning
  let view = 'front', forcedView = null
  function showView(v, flip) {
    const key = v + (flip ? '-' : '')
    if (key === view) return
    view = key
    const front = v === 'front'
    for (const g of [gb, gf, gx, gt]) g.style.display = front ? '' : 'none'
    gv.innerHTML = front ? '' : `<g transform="scale(${flip ? -1 : 1},1)">${ch.views[v](fid)}</g>`
  }

  let mood = MOODS[state] ? state : 'idle', blinkUntil = 0, nextBlink = performance.now() + 1500 + Math.random() * 2500
  let look = [0, 0], tgt = [0, 0], lastKey = ''
  const gestures = []                       // { kind, t0, dur, turns }
  let raf = 0, dead = false
  const shineRect = ch.shine ? gt.querySelector('rect.sh') : null
  let shineAt = -1e9, nextShine = performance.now() + 2500

  // talking: flap between 2-3 mouth shapes like a cartoon (not real lip-sync), with the odd closed beat
  let talkOn = false, talkMouth = null, nextTalk = 0
  function expression(now) {
    const e = { ...(MOODS[mood] || MOODS.idle) }
    if (talkOn) {
      if (now > nextTalk) {
        const opts = (ch.talk || ['o', 'laugh', 'flat', 'o']).filter(x => x !== talkMouth)
        talkMouth = opts[Math.floor(Math.random() * opts.length)]
        nextTalk = now + (talkMouth === 'flat' || talkMouth === 'hum' ? 70 : 110) + Math.random() * 90
      }
      e.mouth = e.talk = talkMouth
    }
    if (now < blinkUntil && e.eye !== 'closed' && !ch.hiddenEyes) e.eye = 'closed'
    return e
  }
  function frame(now) {
    if (dead) return
    // blink
    if (now > nextBlink) { blinkUntil = now + 130; nextBlink = now + 2200 + Math.random() * 3400; if (Math.random() < 0.2) nextBlink = now + 320 }
    const e = expression(now), key = mood + e.eye + e.brow + e.mouth
    if (key !== lastKey) { gx.innerHTML = ch.features(e, mood); lastKey = key }
    // gaze → layered parallax + a slight turn
    look[0] += (tgt[0] - look[0]) * 0.12; look[1] += (tgt[1] - look[1]) * 0.12
    const [lx, ly] = look
    gb.setAttribute('transform', `translate(${(-lx * 4).toFixed(2)},${(ly * 3).toFixed(2)})`)
    gf.setAttribute('transform', `translate(${(lx * 2).toFixed(2)},${(-ly * 1.5).toFixed(2)})`)
    gx.setAttribute('transform', `translate(${(lx * 10).toFixed(2)},${(-ly * 8).toFixed(2)})`)
    gt.setAttribute('transform', `translate(${(lx * 6).toFixed(2)},${(-ly * 4).toFixed(2)})`)
    // gestures
    let ty = 0, sx = 1, sy = 1, rot = lx * 5
    for (let i = gestures.length - 1; i >= 0; i--) {
      const g = gestures[i], u = (now - g.t0) / g.dur
      if (u >= 1) { gestures.splice(i, 1); continue }
      if (g.kind === 'nod') ty += Math.sin(u * Math.PI * 2 * g.turns) * size * 0.06 * (1 - u)
      if (g.kind === 'bounce') { const b = Math.sin(u * Math.PI); ty -= b * size * 0.12; sy *= 1 + b * 0.06; sx *= 1 - b * 0.04 }
      if (g.kind === 'spin') {
        if (ch.views) g.ang = (u * 4 * g.turns) % 4        // steps through the drawn turnaround, no squash
        else sx *= Math.cos(u * Math.PI * 2 * g.turns)
      }
    }
    if (ch.views) {
      const sp = gestures.find(g => g.kind === 'spin' && g.ang !== undefined)
      if (sp) { const q = Math.floor(sp.ang + 0.5) % 4; showView(['front', 'side', 'back', 'side'][q], q === 3) }
      else if (forcedView) showView(forcedView, false)
      else {
        // side profile while moving fast sideways (the art faces left; mirror it to face right)
        const side = view.startsWith('side') ? Math.abs(lx) > 0.45 : Math.abs(lx) > 0.7
        showView(side ? 'side' : 'front', lx > 0)
      }
      if (view !== 'front') gv.setAttribute('transform', `translate(${(lx * 3).toFixed(2)},0)`)
    }
    wrap.style.transform = `translateY(${ty.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(3)},${sy.toFixed(3)})`
    // metal gleam: a light band sweeps across now and then (and on demand via shine())
    if (shineRect) {
      if (now > nextShine) { shineAt = now; nextShine = now + 4500 + Math.random() * 4500 }
      const u = (now - shineAt) / 750
      shineRect.setAttribute('transform', `translate(${(u >= 0 && u <= 1 ? -170 + u * 340 : -200).toFixed(1)},0) rotate(18)`)
    }
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)

  return {
    setState(s) { if (!MOODS[s]) return false; mood = s; return true },
    setLookAt(p) { tgt = p ? [Math.max(-1, Math.min(1, p[0])), Math.max(-1, Math.min(1, p[1]))] : [0, 0] },
    poke(kind, turns = 1) { gestures.push({ kind, t0: performance.now(), dur: kind === 'spin' ? (ch.views ? 1300 : 650) * turns : kind === 'nod' ? 420 * turns : 420, turns }) },
    /** sweep a gleam across a metal head right now */
    shine() { shineAt = performance.now() },
    /** 'back' | 'side' | null (null = follow motion) — only heads with turnaround views */
    setView(v) { forcedView = ch.views?.[v] ? v : null },
    /** mouth flaps while the voice plays */
    setTalk(on) { talkOn = !!on; if (!on) talkMouth = null },
    setFace() {}, setEmphasis() {}, setMuted() {}, setSettleAfterMs() {}, pause() {}, resume() {},
    getState: () => ({ state: mood, clip: null, paused: false }),
    destroy() { dead = true; cancelAnimationFrame(raf); wrap.remove() },
  }
}

/** one entry point for both kinds of head: drawn (SVG) or built (3D engine) */
export function createHead(createAvatar, target, head, opts = {}) {
  if (head.model) return createModelHead(target, { kind: head.model, size: opts.size, state: opts.state })
  if (head.drawn) return createDrawnHead(target, { kind: head.drawn, size: opts.size, state: opts.state })
  return createAvatar(target, { character: head.character, ...opts })
}
