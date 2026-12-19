// Head-only cursor buddy: hangs from the top of the afro beside the cursor, swings as you move,
// settles when you stop. Face, blinks, moods and gaze come from the Bible Strong avatar engine.
import { createAvatar } from './vendor/avatar-web.js'
import { createDrawnHead } from './drawn.js'
import { createModelHead } from './model.js'
import { initGadgets, flyStart, flyEnd, finish } from './gadgets.js'
import './snip.js'                // Alt+Q snip & ask lives in this same overlay
let snipActive = false
addEventListener('buddy-snip', e => { snipActive = e.detail })

const R = 4                       // engine draws at 4× and we scale down → crisp outlines when tiny
const OFF = { x: 1.25, y: 1.45 }  // head sits this far right/below the cursor tip (head units)
let TOP = 0.78                    // pivot = top of the head (hair / hat), in head units above the centre
let character = null              // the active head, sent by the main process (Head Maker)
let drawnKind = null              // or a hand-drawn head (drawn.js)
let modelKind = null              // or a 3D model head (model.js)
const GRAVITY = 1500              // px/s²
const STEP = 1 / 120              // fixed physics step → same feel at 60/120/144 Hz
const MAX_SWING = 0.7             // rad — never spins around
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const q = v => v.toFixed(2)

const headEl = document.getElementById('head')
let hs = 18, baseHs = 18, headScale = 1, paused = false, avatar = null, talking = false

// ---------- cursor (fed by the main process) ----------
const ptr = { x: 0, y: 0, here: false, seen: false, work: null }
let lastMoveAt = performance.now()
window.buddy.onCursor(p => {
  if (!p) { ptr.here = false; return }
  if (!ptr.here) { lpx = p.x; lpy = p.y; vx = vy = 0 }  // arrived from another display: no fling
  ptr.x = p.x; ptr.y = p.y; ptr.here = true; ptr.seen = true; ptr.work = p.work
  if (p.moved) lastMoveAt = performance.now()
})
window.buddy.onSettings(s => {
  paused = s.paused
  baseHs = s.head
  if (baseHs * headScale !== hs || !avatar) { hs = baseHs * headScale; mount() }
})
let headId = null
window.buddy.onHead(h => {
  if (!h?.character && !h?.drawn && !h?.model) return
  const switched = headId && headId !== h.id
  headId = h.id; character = h.character; drawnKind = h.drawn || null; modelKind = h.model || null; TOP = h.top || 0.6
  headScale = h.scale || 1; hs = baseHs * headScale
  setPersonality(h.personality)
  mount()
  if (switched) { avatar?.poke('spin'); emit('spark', 6) }   // a little "poof" when you switch heads
})

function mount() {
  if (!character && !drawnKind && !modelKind) return
  avatar?.destroy(); avatar = null
  headEl.style.width = headEl.style.height = hs * R + 'px'
  try {
    avatar = modelKind ? createModelHead(avatarEl, { kind: modelKind, size: hs * R, state: mood })
           : drawnKind ? createDrawnHead(avatarEl, { kind: drawnKind, size: hs * R, state: mood })
                       : createAvatar('#avatar', { character, state: mood, size: hs * R, ariaLabel: 'Arrow Buddy' })
  }
  catch (e) { window.buddy.log('head failed: ' + e.message) }
  applyTalk()
}
// heads with a drawn mouth flap it; the others (3D, sprite) get a small speaking bob instead
function applyTalk() {
  const flaps = !!avatar?.setTalk
  if (flaps) avatar.setTalk(talking)
  headEl.classList.toggle('talking', talking && !flaps)
}

// ---------- placement: below-right of the cursor, flipping above / left near the taskbar & edges ----------
const ABOVE_Y = -1.15, LEFT_X = -1.15   // head centre when flipped (head units)
let ox = OFF.x, oy = OFF.y              // current offset, eased so a flip glides instead of jumping
function place() {
  const w = ptr.work || { x: 0, y: 0, w: innerWidth, h: innerHeight }
  const margin = hs * 0.75                                   // head half-size + a little air
  // flip when the head would leave the visible area; hysteresis so it doesn't flicker at the line
  const wantLeft = ptr.x + OFF.x * hs + margin > w.x + w.w || (ox < 0 && ptr.x + OFF.x * hs + margin * 1.6 > w.x + w.w)
  const wantUp = ptr.y + OFF.y * hs + margin > w.y + w.h || (oy < 0 && ptr.y + OFF.y * hs + margin * 1.6 > w.y + w.h)
  let tx = wantLeft ? LEFT_X : OFF.x, ty = wantUp ? ABOVE_Y : OFF.y
  // and never let any part of the head sit under the taskbar / off-screen (cursor may be deep inside it)
  const pad = hs * 0.95                                      // afro top/ears from the head centre
  const cx = clamp(ptr.x + tx * hs, w.x + pad, w.x + w.w - pad)
  const cy = clamp(ptr.y + ty * hs, w.y + pad, w.y + w.h - pad * 0.75)
  tx = (cx - ptr.x) / hs; ty = (cy - ptr.y) / hs
  ox += (tx - ox) * 0.14; oy += (ty - oy) * 0.14
}

// ---------- physics: a damped pendulum driven by the cursor's acceleration ----------
let vx = 0, vy = 0, lpx = 0, lpy = 0, th = 0, thV = 0, sq = 0, sqV = 0
function step(dt, stillness) {
  place()
  const dx = ptr.x - lpx, dy = ptr.y - lpy
  if (Math.abs(dx) > 400 || Math.abs(dy) > 400) { lpx = ptr.x; lpy = ptr.y }   // teleport guard
  const nvx = (ptr.x - lpx) / dt, nvy = (ptr.y - lpy) / dt
  const ax = clamp((nvx - vx) * 0.3 / dt, -40000, 40000), ay = clamp((nvy - vy) * 0.3 / dt, -40000, 40000)
  vx += (nvx - vx) * 0.3; vy += (nvy - vy) * 0.3
  lpx = ptr.x; lpy = ptr.y

  const L = 34                                    // virtual length → calm, readable swing
  const damp = 5 + stillness * 7                  // more damping once the cursor rests → clean hang
  const a = (ax * 0.22 * Math.cos(th) - GRAVITY * Math.sin(th)) / L - damp * thV
  thV += a * dt; th += thV * dt
  if (Math.abs(th) > MAX_SWING) { th = Math.sign(th) * MAX_SWING; thV *= -0.25 }
  const sa = -500 * sq - 20 * sqV - ay * 0.00006   // yanked up → stretch, dropped → squash
  sqV += sa * dt; sq = clamp(sq + sqV * dt, -0.1, 0.1)
}

// ---------- particles: z's, music notes, hearts, sparkles, sweat, dizzy stars ----------
const fx = document.getElementById('fx')
const parts = []
let headCx = 0, headCy = 0                       // head centre on screen (updated in draw)
const KINDS = {
  z:     { ch: 'z',  color: '#cfd8ff', size: 0.55, life: 2.2, vx: [6, 14],   vy: [-18, -12], wobble: 6, grow: 0.8 },
  note:  { ch: '♪',  color: '#ffe08a', size: 0.6,  life: 1.6, vx: [-14, 14], vy: [-26, -18], wobble: 10 },
  heart: { ch: '♥',  color: '#ff6b8b', size: 0.55, life: 1.3, vx: [-30, 30], vy: [-40, -24], wobble: 4 },
  spark: { ch: '✦',  color: '#fff3b0', size: 0.5,  life: 0.9, vx: [-45, 45], vy: [-45, 10],  wobble: 0, spin: true },
  sweat: { ch: '💧', color: '#7cc8ff', size: 0.42, life: 0.8, vx: [10, 22],  vy: [-20, -8],  wobble: 0, fall: 90 },
  star:  { ch: '★',  color: '#ffd84d', size: 0.45, life: 1.9, orbit: true },
  excl:  { ch: '!',  color: '#ffffff', size: 0.7,  life: 0.7, vx: [0, 0],    vy: [-14, -14], wobble: 0, pop: true },
  // personality particles
  ha:    { ch: ['HA', 'HA!', 'HEE'], color: ['#3ad05a', '#a64dff'], size: 0.42, life: 1.1, vx: [-40, 40], vy: [-42, -24], wobble: 3, pop: true, bold: true },
  card:  { ch: ['♠', '♣', '♥', '♦', '🃏'], color: ['#f2f2f2', '#ff4d6a'], size: 0.5, life: 1.3, vx: [-36, 36], vy: [-38, -14], spin: true, fall: 40 },
  bat:   { ch: '🦇', color: '#222', size: 0.5, life: 1.4, vx: [-70, 70], vy: [-50, -20], wobble: 12 },
  smoke: { ch: '●', color: ['#6b6f78', '#8a8e96', '#4d5058'], size: 0.8, life: 0.9, vx: [-30, 30], vy: [-18, 8], grow: 1.4 },
  web:   { ch: '🕸', color: '#fff', size: 0.6, life: 1.2, vx: [-55, 55], vy: [-55, -10], spin: true },
  sense: { ch: '〰', color: '#ffd84d', size: 0.5, life: 0.7, side: true, pop: true },
  aster: { ch: '✻', color: ['#f08a62', '#ffb08f', '#d9673f'], size: 0.55, life: 1.4, vx: [-22, 22], vy: [-30, -16], spin: true },
  code:  { ch: ['</>', '{ }', '>_', '01', '✓'], color: ['#9fe8b0', '#ffd08a', '#cfd8ff'], size: 0.36, life: 1.3, vx: [-26, 26], vy: [-30, -18], bold: true },
  rain:  { ch: '💧', color: '#7cc8ff', size: 0.34, life: 0.9, vx: [-6, 6], vy: [10, 20], fall: 160, below: true },
  sun:   { ch: '☀', color: '#ffd84d', size: 0.6, life: 1.4, vx: [-10, 10], vy: [-26, -18], spin: true },
  bow:   { ch: '🌈', color: '#fff', size: 0.7, life: 1.6, vx: [0, 0], vy: [-20, -20], pop: true },
  peace: { ch: '✌', color: '#ffd9b0', size: 0.55, life: 1.2, vx: [-30, 30], vy: [-36, -22], pop: true },
  wstar: { ch: '★', color: ['#ffffff', '#ff4d5e', '#4d7dff'], size: 0.42, life: 1.2, vx: [-45, 45], vy: [-45, -10], spin: true },
  mic:   { ch: '🎤', color: '#fff', size: 0.55, life: 1.4, vx: [-12, 12], vy: [-30, -20], pop: true },
  clank: { ch: ['CLANK', 'TINK', 'KLANG'], color: ['#dfe4ea', '#aeb5be'], size: 0.36, life: 0.9, vx: [-30, 30], vy: [-40, -26], pop: true, bold: true },
  // Mahdi's ink set: black print shapes with a white edge, same as his art (no colour, no emoji)
  inkheart: { ch: '♥', color: '#111114', ink: true, size: 0.5, life: 1.5, vx: [-26, 26], vy: [-36, -22], wobble: 3, pop: true },
  inkbit:   { ch: ['■', '▲', '◆'], color: '#111114', ink: true, size: 0.28, life: 0.9, vx: [-45, 45], vy: [-45, 5], spin: true },
  inksplat: { ch: ['■', '▲', '◆', '▪'], color: '#111114', ink: true, size: 0.3, life: 1.0, vx: [-85, 85], vy: [-60, -20], spin: true, fall: 170 },
  inknote:  { ch: ['♪', '♫'], color: '#111114', ink: true, size: 0.55, life: 1.6, vx: [-14, 14], vy: [-26, -18], wobble: 8 },
  inkz:     { ch: 'Z', color: '#111114', ink: true, bold: true, size: 0.5, life: 2.2, vx: [6, 14], vy: [-18, -12], wobble: 5, grow: 0.8 },
  inkexcl:  { ch: '!', color: '#111114', ink: true, bold: true, size: 0.75, life: 0.8, vx: [0, 0], vy: [-14, -14], pop: true },
  inkq:     { ch: '?', color: '#111114', ink: true, bold: true, size: 0.6, life: 1.3, vx: [-6, 6], vy: [-18, -12], pop: true },
  inkstar:  { ch: '✕', color: '#111114', ink: true, size: 0.34, life: 1.9, orbit: true },
  inkdrop:  { ch: '▼', color: '#111114', ink: true, size: 0.3, life: 0.8, vx: [10, 22], vy: [-20, -8], fall: 90 },
  dots:     { ch: '...', color: '#111114', ink: true, bold: true, size: 0.5, life: 1.5, vx: [0, 0], vy: [-12, -12], pop: true },
  inkdash:  { ch: '—', color: '#111114', ink: true, size: 0.55, life: 0.45, vx: [-20, 20], vy: [-6, 6] },
  steel: { ch: '✦', color: ['#ffffff', '#cfd5dc', '#9aa1aa'], size: 0.42, life: 0.7, vx: [-80, 80], vy: [-70, 10], spin: true, fall: 120 },
  beat:  { ch: ['♪', '♫'], color: ['#dfe4ea', '#ffd84d'], size: 0.55, life: 1.6, vx: [-14, 14], vy: [-26, -18], wobble: 10 },
}
const rnd = ([a, b]) => a + Math.random() * (b - a)
const pick = v => Array.isArray(v) ? v[Math.floor(Math.random() * v.length)] : v
function emit(kind, n = 1) {
  const k = KINDS[(pers.swap && pers.swap[kind]) || kind]   // a character can redraw the shared effects in its own style
  for (let i = 0; i < n; i++) {
    if (parts.length > 40) parts.shift().el.remove()
    const el = document.createElement('span')
    el.className = 'p'; el.textContent = pick(k.ch); el.style.color = pick(k.color)
    if (k.bold) el.style.fontFamily = 'ui-rounded, "Segoe UI", system-ui, sans-serif'
    if (k.ink) { el.style.fontWeight = '900'; el.style.textShadow = '0 0 1px #fff, 2px 0 #fff, -2px 0 #fff, 0 2px #fff, 0 -2px #fff' }
    fx.append(el)
    const side = k.side ? (i % 2 ? 1 : -1) : 0
    parts.push({
      el, k, t: 0, i, n,
      x: headCx + hs * (k.orbit ? 0 : side ? side * 0.85 : kind === 'sweat' ? 0.45 : 0.35 * (Math.random() - 0.3)),
      y: headCy - hs * (kind === 'sweat' ? 0.2 : k.below ? -0.45 : side ? 0.1 : 0.55),
      vx: k.vx ? rnd(k.vx) : side * 10, vy: k.vy ? rnd(k.vy) : 0, ph: Math.random() * 6.28,
    })
  }
}
function updateParticles(dt) {
  const u18 = hs / 18
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i], k = p.k
    p.t += dt
    const u = p.t / k.life
    if (u >= 1) { p.el.remove(); parts.splice(i, 1); continue }
    let x, y, rot = 0, sc = 1
    if (k.orbit) {                         // dizzy stars circle the head
      const a = p.t * 5.5 + (p.i / p.n) * Math.PI * 2
      x = headCx + Math.cos(a) * hs * 0.75; y = headCy - hs * 0.62 + Math.sin(a) * hs * 0.22
      sc = 0.75 + 0.25 * Math.sin(a)
    } else {
      if (k.fall) p.vy += k.fall * dt
      p.x += p.vx * dt * u18; p.y += p.vy * dt * u18
      x = p.x + Math.sin(p.t * 5 + p.ph) * (k.wobble || 0) * u18 * u; y = p.y
      if (k.spin) rot = p.t * 400
      if (k.grow) sc = 0.6 + k.grow * u
      if (k.pop) sc = u < 0.2 ? (u / 0.2) * 1.2 : 1
    }
    const alpha = u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.6) / 0.4)
    p.el.style.opacity = alpha.toFixed(3)
    p.el.style.fontSize = (k.size * hs).toFixed(1) + 'px'
    p.el.style.transform = `translate(${q(x)}px, ${q(y)}px) translate(-50%, -50%) rotate(${rot.toFixed(0)}deg) scale(${sc.toFixed(3)})`
  }
}

// ---------- special moves (used by personalities) ----------
// flip: turn upside down on the spot (Spider-Man hang); jitter: shake with laughter; fade: vanish (Batman);
// bob: float up and down (cloud); hop: little vertical hops (typing / head-bang)
const fxs = { flipUntil: 0, flip: 0, jitterUntil: 0, fadeUntil: 0, fadeFrom: 0, hopUntil: 0, hopSpeed: 0 }
let bobAmp = 0

// ---------- drawing ----------
function draw(now, stillness) {
  const breath = stillness * Math.sin(now / 650) * 0.022     // slow idle breathing
  const s = sq + breath
  fxs.flip += ((now < fxs.flipUntil ? Math.PI : 0) - fxs.flip) * 0.12
  const jit = now < fxs.jitterUntil ? Math.sin(now / 28) * 0.1 : 0
  const bob = bobAmp * Math.sin(now / 720) * hs * stillness
  const hop = now < fxs.hopUntil ? -Math.abs(Math.sin(now / fxs.hopSpeed)) * hs * 0.14 : 0
  const px = ptr.x + ox * hs, py = ptr.y + oy * hs - hs * TOP + bob + hop
  headCx = px - Math.sin(th) * hs * TOP; headCy = py + Math.cos(th) * hs * TOP
  headEl.style.transform =
    `translate(${q(px)}px, ${q(py)}px) rotate(${q(th + jit)}rad) translate(0px, ${q(hs * TOP)}px) rotate(${q(fxs.flip)}rad)` +
    ` scale(${q((1 - s * 0.6) / R)}, ${q((1 + s) / R)}) translate(${q(-hs * R / 2)}px, ${q(-hs * R / 2)}px)`
  // vanish: fade out fast, stay gone a beat, fade back
  let op = 1
  if (now < fxs.fadeUntil) { const t = (now - fxs.fadeFrom) / (fxs.fadeUntil - fxs.fadeFrom); op = t < 0.2 ? 1 - t / 0.2 : t > 0.75 ? (t - 0.75) / 0.25 : 0 }
  avatarEl.style.opacity = op.toFixed(3)
}
const avatarEl = document.getElementById('avatar')

// ---------- behaviour ----------
// moods come from the engine's catalogue; "actions" are short reactions that hold the stage a moment
let mood = 'idle', moodSince = 0, nextGlance = 0
let actionUntil = 0, lookHoldUntil = 0, nextFidget = performance.now() + 6000, nextEmit = 0
const cooldown = { shake: 0, circle: 0, stop: 0 }
let pending = null                                   // a follow-up action { at, run }
let restedMs = 0, nextFast = 0
function setMood(next, now) { if (next !== mood) { mood = next; moodSince = now; avatar?.setState(next) } }
function act(now, state, ms, { gesture, look, burst, kick } = {}) {
  setMood(state, now); actionUntil = now + ms
  if (gesture) avatar.poke(gesture)
  if (look !== undefined) { avatar.setLookAt(look); lookHoldUntil = now + ms }
  if (burst) emit(burst[0], burst[1])
  if (kick) thV += kick
}
// the cursor tip as seen from the head, to "look at" it
const lookAtCursor = () => [clamp(-Math.sign(ox) * 0.7, -1, 1), clamp(-Math.sign(oy) * 0.75, -1, 1)]

// ---------- personalities: each character reacts in its own way ----------
// hooks (all optional): shake, circle, stop, fast (while dragged fast), wake (moved after resting),
// fidget (idle; return false to use a default one), ambient (idle particles), bob (float amount)
const side = () => (Math.random() < 0.5 ? -1 : 1)
const PERSONALITIES = {
  buddy: {},
  mahdi: {
    // deadpan and unbothered: side-eyes you, sighs, turns his back. Affection is rare, small and smug.
    swap: { heart: 'inkheart', spark: 'inkbit', note: 'inknote', z: 'inkz', excl: 'inkexcl', star: 'inkstar', sweat: 'inkdrop', sense: 'inkexcl' },
    circle: now => {                       // a slow turnaround (front, side, back), then a smug little ink heart
      act(now, 'suspicious', 1500, { gesture: 'spin' })
      pending = { at: now + 1350, run: t => act(t, 'proud', 1500, { burst: ['inkheart', 2] }) }
    },
    shake: now => {
      act(now, 'angry', 1400, { burst: ['inksplat', 6] }); fxs.jitterUntil = now + 260
      pending = { at: now + 1400, run: t => act(t, 'drowsy', 1500, { burst: ['dots', 1] }) }   // ...whatever
    },
    stop: now => {
      act(now, 'surprised', 550, { burst: ['inkexcl', 1] })
      pending = { at: now + 550, run: t => act(t, 'suspicious', 1300, { look: lookAtCursor() }) }
    },
    fast: now => Math.random() < 0.2 && emit('inkdash'),
    wake: now => act(now, 'waking', 900, { burst: ['dots', 1] }),
    fidget: now => {
      const r = Math.random()
      if (r < 0.28) act(now, 'suspicious', 2200, { look: lookAtCursor() })                 // side-eye
      else if (r < 0.46) act(now, 'curious', 1900, { look: [side(), 0] })                  // looks away: his side profile
      else if (r < 0.62) act(now, 'drowsy', 1800, { burst: ['dots', 1] })                  // unimpressed sigh
      else if (r < 0.74) act(now, 'humming', 2600)
      else if (r < 0.86) act(now, 'confused', 1500, { burst: ['inkq', 1] })
      else act(now, 'proud', 1400, { burst: ['inkheart', 1] })
    },
  },
  joker: {
    // laughs at everything, throws playing cards, cackles maniacally when shaken
    shake: now => { act(now, 'laughing', 2200, { burst: ['ha', 4] }); fxs.jitterUntil = now + 1800; emit('card', 4) },
    circle: now => { act(now, 'excited', 1800, { gesture: 'spin', burst: ['card', 6] }); emit('ha', 2) },
    stop: now => { act(now, 'laughing', 900, { gesture: 'bounce', burst: ['ha', 1] }); fxs.jitterUntil = now + 700 },
    fast: now => Math.random() < 0.25 && emit('card'),
    fidget: now => {
      const r = Math.random()
      if (r < 0.4) { act(now, 'laughing', 1800, { burst: ['ha', 3] }); fxs.jitterUntil = now + 1400 }
      else if (r < 0.65) act(now, 'suspicious', 1800, { look: lookAtCursor(), burst: ['card', 1] })   // sly side-eye
      else if (r < 0.8) act(now, 'playful', 1600, { burst: ['card', 3], kick: side() * 1.6 })           // card trick
      else return false
    },
  },
  batman: {
    // broods, scans the city, vanishes in smoke, bats scatter when he moves fast
    shake: now => { act(now, 'angry', 1200, { burst: ['smoke', 4] }); fxs.fadeFrom = now; fxs.fadeUntil = now + 1400 },
    circle: now => act(now, 'proud', 1600, { gesture: 'spin', burst: ['bat', 5] }),
    stop: now => { act(now, 'suspicious', 900, { burst: ['smoke', 3] }); sqV -= 2 },
    fast: now => Math.random() < 0.18 && emit('bat'),
    fidget: now => {
      const r = Math.random()
      if (r < 0.35) act(now, 'suspicious', 2600, { look: [side() * 0.9, -0.15] })              // scans the area
      else if (r < 0.55) { act(now, 'angry', 1700, { burst: ['smoke', 3] }); fxs.fadeFrom = now; fxs.fadeUntil = now + 1600 } // vanishes
      else if (r < 0.75) act(now, 'idle', 1600, { burst: ['bat', 3], look: [0, 0.8] })         // looks up, bats fly
      else act(now, 'suspicious', 1800, { look: lookAtCursor() })                               // stares at you
    },
    ambient: now => mood === 'idle' && Math.random() < 0.02 && emit('bat'),
  },
  spider: {
    // web-slings, hangs upside down, spider-sense tingles when you suddenly move
    shake: now => { act(now, 'surprised', 1000, { burst: ['sense', 2] }); pending = { at: now + 900, run: t => act(t, 'confused', 1600, { burst: ['star', 3] }) } },
    circle: now => { act(now, 'excited', 1800, { gesture: 'spin', burst: ['web', 4] }); fxs.flipUntil = now + 700 },
    stop: now => act(now, 'surprised', 800, { gesture: 'bounce', burst: ['web', 2] }),
    fast: now => Math.random() < 0.3 && emit('web'),
    wake: now => act(now, 'surprised', 700, { burst: ['sense', 4] }),               // spider-sense!
    fidget: now => {
      const r = Math.random()
      if (r < 0.35) { fxs.flipUntil = now + 2600; act(now, 'happy', 2600, { burst: ['web', 1] }) }  // hangs upside down
      else if (r < 0.55) act(now, 'curious', 1500, { burst: ['sense', 2], look: [side() * 0.9, 0.2] })
      else if (r < 0.75) act(now, 'playful', 1800, { kick: side() * 2.4, burst: ['web', 2] })       // swings on a web
      else return false
    },
  },
  claude: {
    // thinks (✻), writes code, gets excited about a good idea
    shake: now => { act(now, 'confused', 1600, { burst: ['aster', 3] }) },
    circle: now => { act(now, 'excited', 1800, { gesture: 'spin', burst: ['aster', 6] }); emit('code', 2) },
    stop: now => act(now, 'surprised', 700, { gesture: 'nod', burst: ['excl', 1] }),
    fidget: now => {
      const r = Math.random()
      if (r < 0.35) { act(now, 'curious', 2400, { look: [0.5, 0.6] }); emit('aster', 2) }                  // thinking…
      else if (r < 0.7) { act(now, 'happy', 2200, { burst: ['code', 2] }); fxs.hopUntil = now + 2000; fxs.hopSpeed = 70 } // typing
      else if (r < 0.85) act(now, 'happy', 1500, { gesture: 'nod', burst: ['code', 1] })                // ✓ done
      else return false
    },
    ambient: now => mood === 'curious' && Math.random() < 0.08 && emit('aster'),
  },
  cloud: {
    // floats, rains when upset, shines when happy, makes rainbows
    bob: 1,
    shake: now => { act(now, 'sad', 1800, { burst: ['rain', 4] }); pending = { at: now + 500, run: () => emit('rain', 4) } },
    circle: now => { act(now, 'excited', 1800, { gesture: 'spin', burst: ['bow', 1] }); emit('sun', 2) },
    stop: now => act(now, 'surprised', 700, { burst: ['rain', 2] }),
    fidget: now => {
      const r = Math.random()
      if (r < 0.3) act(now, 'happy', 1800, { burst: ['sun', 2] })
      else if (r < 0.5) act(now, 'drowsy', 2200, { burst: ['z', 1] })
      else if (r < 0.65) act(now, 'excited', 1600, { burst: ['bow', 1] })
      else return false
    },
  },
  doom: {
    // the masked villain: nods to the beat, grabs the mic, metal clanks and throws sparks, menacing stare
    shake: now => { act(now, 'angry', 1300, { burst: ['clank', 2] }); emit('steel', 6) },
    circle: now => { act(now, 'proud', 1800, { gesture: 'spin', burst: ['beat', 3] }); emit('mic') },
    stop: now => { act(now, 'surprised', 700, { gesture: 'bounce', burst: ['clank', 1] }); emit('steel', 3) },
    fast: now => Math.random() < 0.15 && emit('steel'),
    fidget: now => {
      const r = Math.random()
      if (r < 0.35) { act(now, 'humming', 2400, { burst: ['beat', 2] }); avatar.poke('nod', 4) }        // nods to the beat
      else if (r < 0.55) act(now, 'proud', 1600, { burst: ['mic', 1] })                                   // on the mic
      else if (r < 0.72) act(now, 'suspicious', 2000, { look: lookAtCursor() })                         // menacing stare
      else if (r < 0.85) { act(now, 'idle', 900, { gesture: 'nod', burst: ['steel', 3] }) }             // glints
      else return false
    },
    ambient: now => mood === 'humming' && Math.random() < 0.06 && emit('beat'),
  },
  rocker: {
    // throws peace signs, head-bangs, stars and stripes
    shake: now => { act(now, 'excited', 1600, { gesture: 'nod' }); avatar.poke('nod', 3); emit('wstar', 5) },
    circle: now => act(now, 'proud', 1800, { gesture: 'spin', burst: ['peace', 3] }),
    stop: now => act(now, 'proud', 800, { gesture: 'bounce', burst: ['peace', 1] }),
    fidget: now => {
      const r = Math.random()
      if (r < 0.35) act(now, 'proud', 1600, { burst: ['peace', 2] })                                      // ✌
      else if (r < 0.6) { act(now, 'excited', 1800); avatar.poke('nod', 4); fxs.hopUntil = now + 1500; fxs.hopSpeed = 90 } // head-bang
      else if (r < 0.75) act(now, 'suspicious', 1500, { look: lookAtCursor(), burst: ['wstar', 2] })      // too cool
      else return false
    },
  },
}
let pers = PERSONALITIES.buddy
let persName = 'buddy'
const setPersonality = name => { persName = PERSONALITIES[name] ? name : 'buddy'; pers = PERSONALITIES[name] || PERSONALITIES.buddy; bobAmp = (pers.bob || 0) * 0.07 }

// gesture tracking
let lastSignX = 0, reversals = [], lastAng = null, turn = 0, turnT = 0, peak = 0
function detect(now, dt, speed) {
  // shake: fast left-right reversals → scared, then dizzy
  const sx = Math.abs(vx) > 450 ? Math.sign(vx) : 0
  if (sx && lastSignX && sx !== lastSignX) reversals.push(now)
  if (sx) lastSignX = sx
  reversals = reversals.filter(t => now - t < 900)
  if (reversals.length >= 4 && now > cooldown.shake) {
    reversals = []; cooldown.shake = now + 3500
    if (pers.shake) { pers.shake(now); return }
    act(now, 'scared', 900, { burst: ['sweat', 2] })
    pending = { at: now + 900, run: t => act(t, 'confused', 2000, { burst: ['star', 3] }) }
    return
  }
  // circle: direction of motion keeps turning the same way → excited spin + hearts
  if (speed > 260) {
    const a = Math.atan2(vy, vx)
    if (lastAng !== null) {
      let d = a - lastAng
      if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI
      // a sharp reversal (shake / zig-zag) isn't circling: start over
      if (Math.abs(d) > 1.2) turn = 0; else turn += d
      turnT = now
    }
    lastAng = a
  } else if (now - turnT > 350) { turn = 0; lastAng = null }
  if (Math.abs(turn) > Math.PI * 2.2 && now > cooldown.circle) {
    turn = 0; cooldown.circle = now + 4000
    if (pers.circle) { pers.circle(now); return }
    act(now, 'excited', 1800, { gesture: 'spin', burst: ['heart', 5] })
    emit('spark', 6)
    return
  }
  // hard stop after a fast fling → squash, "!" and a little bounce
  peak = Math.max(peak * Math.pow(0.02, dt), speed)
  if (peak > 1700 && speed < 160 && now > cooldown.stop) {
    peak = 0; cooldown.stop = now + 1500
    sqV -= 3.5
    if (pers.stop) { pers.stop(now); return }
    act(now, 'surprised', 700, { gesture: 'bounce', burst: ['excl', 1] })
  }
}

// idle fidgets: something small every few seconds while the cursor rests
function fidget(now) {
  if (pers.fidget && Math.random() < 0.8 && pers.fidget(now) !== false) return   // mostly in character
  const r = Math.random()
  const side = Math.random() < 0.5 ? -1 : 1
  if (r < 0.18) act(now, 'idle', 1200, { gesture: 'nod' })
  else if (r < 0.34) act(now, 'curious', 1800, { look: lookAtCursor() })          // peeks at the cursor
  else if (r < 0.48) act(now, 'humming', 3200)                                  // ♪ notes
  else if (r < 0.60) act(now, 'happy', 1500, { gesture: 'bounce' })
  else if (r < 0.70) act(now, 'playful', 2200, { kick: side * 2.2 })            // swings himself
  else if (r < 0.80) act(now, 'shy', 1600, { look: [side * 0.8, -0.4] })
  else if (r < 0.90) act(now, 'suspicious', 1600, { look: lookAtCursor() })
  else act(now, 'idle', 900, { kick: side * 1.4, gesture: 'nod' })
}

function behave(now, dt) {
  if (!avatar) return
  const speed = Math.hypot(vx, vy), idleMs = now - lastMoveAt
  // moved again after resting a while → "wake" reaction (e.g. spider-sense)
  if (pers.wake && idleMs < 120 && restedMs > 2500 && now > actionUntil) pers.wake(now)
  restedMs = idleMs > 120 ? idleMs : 0
  detect(now, dt, speed)
  if (pers.fast && speed > 900 && now > (nextFast || 0)) { pers.fast(now); nextFast = now + 120 }
  if (pending && now >= pending.at) { const p = pending; pending = null; p.run(now) }
  const busy = now < actionUntil

  if (!busy) {
    if (speed > 700) setMood('dragging', now)
    else if (idleMs > 45000) setMood('sleeping', now)
    else if (idleMs > 25000) setMood('drowsy', now)
    else if (mood === 'sleeping' || mood === 'drowsy') { if (idleMs < 300) act(now, 'waking', 1500, { gesture: 'bounce', burst: ['excl', 1] }) }
    else if (mood !== 'idle' && now - moodSince > 450 && speed < 200) setMood('idle', now)
    if (idleMs > 1800 && idleMs < 25000 && mood === 'idle' && now > nextFidget) {
      fidget(now); nextFidget = now + 5000 + Math.random() * 7000
    }
  }
  if (speed > 200) nextFidget = Math.max(nextFidget, now + 3000)

  // ambient particles for the current mood
  if (now > nextEmit) {
    if (mood === 'sleeping') { emit('z'); nextEmit = now + 1100 }
    else if (mood === 'drowsy') { if (Math.random() < 0.3) emit('z'); nextEmit = now + 1600 }
    else if (mood === 'humming') { emit('note'); nextEmit = now + 520 }
    else if (mood === 'happy' || mood === 'excited') { emit('spark'); nextEmit = now + 350 }
    else { if (pers.ambient && idleMs > 1500) pers.ambient(now); nextEmit = now + 200 }
  }

  // gaze
  if (now < lookHoldUntil) return
  avatar.setMotion?.(vx, vy)                         // 3D fur blows back as you move
  if (speed > 200) {
    avatar.setLookAt([clamp(vx / 1400, -1, 1), clamp(-vy / 1400, -1, 1)])
    nextGlance = now + 500
  } else if (now > nextGlance && mood !== 'sleeping') {
    const r = Math.random()
    avatar.setLookAt(r < 0.22 ? lookAtCursor() : r < 0.32 ? null
      : [+((Math.random() * 2 - 1) * 0.9).toFixed(2), +((Math.random() * 2 - 1) * 0.6).toFixed(2)])
    nextGlance = now + 700 + Math.random() * 1700
  }
}

// ---------- loop ----------
let last = performance.now(), acc = 0
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now
  const visible = ptr.here && ptr.seen && !paused && !snipActive
  headEl.classList.toggle('on', visible)
  fx.classList.toggle('on', visible)
  if (visible) {
    const stillness = clamp(((now - lastMoveAt) / 1000 - 0.12) / 0.6, 0, 1)
    if (reduced) { th = thV = sq = 0; lpx = ptr.x; lpy = ptr.y; place() }
    else {
      acc += dt
      let n = 0
      while (acc >= STEP && n < 24) { step(STEP, stillness); acc -= STEP; n++ }
      if (n === 24) acc = 0
    }
    behave(now, dt)
    draw(now, reduced ? 0 : stillness)
    updateParticles(dt)
  } else acc = 0
  requestAnimationFrame(frame)
}
// ---------- Claude at work ----------
// listen/think: perched top center, drawn bigger (re-rendered at the new size, so it stays sharp)
// fly: jet flame on while it travels; work: rides the cursor; done: happy bounce + thumbs-up; null: back to normal
// each mascot flies with its own gadget and finishes with its own move (gadgets.js)
let boost = 1
function setBoost(k) { if (k === boost) return; boost = k; hs = baseHs * headScale * boost; mount() }
initGadgets(headEl)
// talking: flap the mouth while the voice plays (re-applied when the head changes mid-sentence)
window.buddy.onTalk?.(on => { talking = !!on; applyTalk() })
window.buddy.onMode(m => {
  const now = performance.now()
  // Mahdi's fly-up is his own art turning its back, no gadget
  if (m === 'fly') { if (persName !== 'mahdi') flyStart(persName); avatar?.setView?.('back') } else { if (persName !== 'mahdi') flyEnd(persName); avatar?.setView?.(null) }
  if (m === 'listen') { setBoost(2); act(now, 'curious', 1400, { gesture: 'bounce' }) }
  else if (m === 'think') act(now, 'curious', 4000, {})
  else if (m === 'done') { act(now, 'happy', 1500, { gesture: 'bounce' }); finish(persName) }
  else if (m === 'oops') { act(now, 'sad', 1400, {}); fxs.jitterUntil = now + 450 }
  else if (m === null) setBoost(1)
})

mount()
requestAnimationFrame(frame)
