// Snip & ask, drawn inside the buddy's own transparent overlay (no extra window): the live screen dims,
// you drag a gently wobbly selection, and an ask panel opens beside it.
import { createAvatar } from './vendor/avatar-web.js'
import { createHead } from './drawn.js'
import { THEMES, themeOf, reveal, cancelReveal } from './reveal.js'

const $ = s => document.querySelector(s)
const root = $('#snip')
let snipping = false
const api = window.buddy.snip
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const holePath = $('#holePath'), edge = $('#edge'), edgeGlow = $('#edgeGlow'), fxSvg = $('#snipfx'), revealL = $('#reveal')
const panel = $('#panel'), answerEl = $('#answer'), qEl = $('#q'), sendBtn = $('#send'), sizeEl = $('#size'), hint = $('#hint')

let W = innerWidth, H = innerHeight
let sel = null            // { x0, y0, x1, y1 } while dragging / after release (screen px)
let disp = null           // what is drawn: eases toward sel every frame, so the box glides instead of jumping
let lastFrame = 0, theme = 'buddy', curHead = null
let dragging = false, released = false, releaseAt = 0
let speed = 0, lastPt = null
let buddy = null, buddyId = null, busy = false, answerText = '', answerNode = null

// ---------- voice replies (Kokoro): speak each finished sentence while the answer streams ----------
let voiceOn = localStorage.getItem('readAloud') !== 'off', spoken = 0, speakQueue = Promise.resolve(), synthQueue = Promise.resolve(), audio = null, speechGen = 0
const voiceBtn = document.querySelector('#voice')
const showVoice = () => { voiceBtn.checked = voiceOn }
showVoice()
voiceBtn.onchange = () => { voiceOn = voiceBtn.checked; localStorage.setItem('readAloud', voiceOn ? 'on' : 'off'); if (!voiceOn) stopVoice() }
function stopVoice() {
  speechGen++; speakQueue = Promise.resolve(); synthQueue = Promise.resolve()
  audio?.pause(); audio = null
  api.speakCancel?.()                       // drop any voice work still waiting at Kokoro
}
function plain(s) {    // what to say out loud: no code blocks, no markdown symbols
  return s.replace(/```[\s\S]*?```/g, ' (code shown on screen) ').replace(/`([^`]+)`/g, '$1').replace(/[*#>_]/g, '').replace(/^\s*[-•]\s+/gm, '').replace(/\s+/g, ' ').trim()
}
const vlog = m => window.buddy.log?.('[voice] ' + m)
function queueSpeech(text) {
  const say = plain(text)
  if (!voiceOn || say.length < 2) return
  const gen = speechGen
  // Kokoro runs on the CPU: one request at a time is ~1 s, several at once crawl. So synthesis is a single
  // queue (the next piece is made while the current one plays), and playback is a second queue.
  const mp3 = synthQueue = synthQueue.then(() => gen === speechGen ? api.speak(say) : null)
  speakQueue = speakQueue.then(async () => {
    const b64 = await mp3; if (!b64 && gen === speechGen) vlog('no audio from Kokoro')
    if (!b64 || gen !== speechGen) return
    await new Promise(res => {
      audio = new Audio('data:audio/mpeg;base64,' + b64)
      let done = false; const finish = () => { if (!done) { done = true; clearTimeout(guard); res() } }
      audio.onended = audio.onerror = audio.onpause = finish
      // never let one sound block the rest: give up after its length + a little
      const guard = setTimeout(finish, 30000)
      audio.onloadedmetadata = () => { clearTimeout(guard); setTimeout(finish, (audio.duration || 20) * 1000 + 1500) }
      audio.play().catch(e => { vlog('play failed: ' + e.message); finish() })
    })
  })
}
/** speak whatever full sentences have arrived since last time (or the rest, at the end) */
function speakNew(final = false) {
  const rest = answerText.slice(spoken)
  if (/```/.test(rest) && (rest.match(/```/g) || []).length % 2 === 1 && !final) return   // wait for code blocks to close
  // the very first piece goes as soon as a clause is done (a comma will do), so the voice starts quickly
  const m = final ? rest.length : (() => { const r = spoken === 0 ? /[.!?,;:](\s|$)|\n\n/g : /[.!?](\s|$)|\n\n/g; let last = -1, x; while ((x = r.exec(rest))) { last = x.index + x[0].length; if (spoken === 0 && last >= 24) break } return last })()
  if (m <= 0 || (!final && m < (spoken === 0 ? 20 : 120))) return
  queueSpeech(rest.slice(0, m)); spoken += m
}

// ---------- start ----------
const fullDim = () => `M0,0H${innerWidth}V${innerHeight}H0Z`
// main asks us to clear the stage first (so the live buddy isn't in the screenshot), then starts the snip
api.onPrepare(() => dispatchEvent(new CustomEvent('buddy-snip', { detail: true })))
api.onStart(async d => {
  snipping = true; dispatchEvent(new CustomEvent('buddy-snip', { detail: true }))
  sel = disp = null; dragging = released = false; clearEdge(); holePath.setAttribute('d', fullDim())
  closePanel(); hint.style.opacity = 1; root.classList.add('on'); root.focus?.()
  if (!reduced) fxSvg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' })   // the dim fades in
  $('#sub').textContent = `Answers come from ${d.model.split(':')[0]} on your laptop`
  W = innerWidth; H = innerHeight
  const head = await api.head(); curHead = head
  applyTheme(head)
  applyPalette(head)
  if (head?.id !== buddyId) {               // the panel's little head: rebuilt only when you switch buddies
    buddy?.destroy?.(); buddy = null; $('#buddy').innerHTML = ''; buddyId = head?.id
    try { buddy = createHead(createAvatar, $('#buddy'), head, { size: 34, state: 'idle' }) } catch {}
  }
})
const clearEdge = () => { edge.removeAttribute('d'); edgeGlow.removeAttribute('d') }
function endSnip() {
  snipping = false; stopVoice(); closePanel(); sel = disp = null; dragging = false
  clearEdge(); root.classList.remove('on')
  dispatchEvent(new CustomEvent('buddy-snip', { detail: false }))
}
api.onEnd(endSnip)
const close = () => { stopVoice(); api.stop(); api.close() }     // main ends the snip and calls onEnd

// ---------- colours from the active buddy ----------
// one accent colour for the snip outline, buttons and focus rings, taken from what the buddy is made of
const DRAWN_ACCENT = { joker: '#2a9b45', batman: '#c9ccd6', spider: '#e0343d', bandana: '#4a6bd0' }
const MODEL_ACCENT = { batman3d: '#e2a576', doom3d: '#c9ced5', claude3d: '#f08a62' }
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const lum = h => { const [r, g, b] = hexRgb(h).map(c => c <= 0.04 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const sat = h => { const c = hexRgb(h), mx = Math.max(...c), mn = Math.min(...c); return mx ? (mx - mn) / mx : 0 }
const mix = (h, t) => '#' + hexRgb(h).map(c => Math.round((c + (1 - c) * t) * 255).toString(16).padStart(2, '0')).join('')
function accentOf(head) {
  if (head?.drawn) return DRAWN_ACCENT[head.drawn]
  if (head?.model) return MODEL_ACCENT[head.model]
  const ch = head?.character; if (!ch) return null
  const cols = [ch.colors?.body, ...(ch.body?.nodes || []).map(n => n.color)].filter(c => /^#[0-9a-f]{6}$/i.test(c || ''))
  // the most colourful part wins (a cap, hair, the head itself); greys only if that's all there is
  return cols.sort((a, b) => sat(b) - sat(a))[0] || ch.colors?.body
}
// each character gets its own panel look (CSS on data-p) and its own words
function applyTheme(head) {
  theme = themeOf(head?.personality)
  const t = THEMES[theme]
  root.dataset.p = theme
  // My Head already wears diamond earrings, so its panel is iced out to match
  root.dataset.look = head?.id === 'my-head' ? 'iced' : ''
  showPersona()
}
// ---------- who answers: Buddy (the character's own words), Jarvis or Edith ----------
const PERSONA_TEXT = {
  jarvis: { title: 'At your service, sir.', ph: 'What can I do for you, sir?', send: 'Ask' },
  edith: { title: 'EDITH online.', ph: 'What do you need, boss?', send: 'Ask' },
}
let persona = localStorage.getItem('persona') || 'buddy'
function showPersona() {
  const t = PERSONA_TEXT[persona] || THEMES[theme]
  $('#panel h1').textContent = t.title
  qEl.placeholder = t.ph
  $('#sendLabel').textContent = t.send
  document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.m === persona)))
  api.persona?.(persona)
}
$('#modes').addEventListener('click', e => {
  const m = e.target.closest('button')?.dataset.m; if (!m || m === persona) return
  persona = m; localStorage.setItem('persona', m); stopVoice(); showPersona(); qEl.focus()
})
function applyPalette(head) {
  let a = (root.dataset.look === 'iced' && '#e6f0ff') || THEMES[theme]?.accent || accentOf(head) || '#8ab4f8'
  for (let i = 0; i < 6 && lum(a) < 0.16; i++) a = mix(a, 0.25)        // keep it visible on the dark panel
  root.style.setProperty('--accent', a)
  root.style.setProperty('--on-accent', lum(a) > 0.45 ? '#15161a' : '#ffffff')
}

// ---------- the wobbly path ----------
// walk the rectangle's outline, push each point in/out along its normal by layered waves, then smooth it
function jellyPath(x0, y0, x1, y1, t, amp) {
  const w = x1 - x0, h = y1 - y0, per = 2 * (w + h), n = Math.max(36, Math.min(160, Math.round(per / 9)))
  const r = Math.min(14, w / 3, h / 3), pts = []
  for (let i = 0; i < n; i++) {
    const s = (i / n) * per
    let x, y, nx, ny
    if (s < w) { x = x0 + s; y = y0; nx = 0; ny = -1 }
    else if (s < w + h) { x = x1; y = y0 + (s - w); nx = 1; ny = 0 }
    else if (s < 2 * w + h) { x = x1 - (s - w - h); y = y1; nx = 0; ny = 1 }
    else { x = x0; y = y1 - (s - 2 * w - h); nx = -1; ny = 0 }
    // pull corners in a little so they read as rounded
    const cx = Math.min(Math.max(x, x0 + r), x1 - r), cy = Math.min(Math.max(y, y0 + r), y1 - r)
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy)
    if (d > r) { x = cx + dx / d * r; y = cy + dy / d * r }
    const wave = Math.sin(s * 0.045 + t * 4.2) * 0.6 + Math.sin(s * 0.013 - t * 2.7) * 0.4 + Math.sin(s * 0.09 + t * 3.1) * 0.12
    pts.push([x + nx * wave * amp, y + ny * wave * amp])
  }
  // Catmull-Rom → cubic Béziers (closed)
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n]
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d + 'Z'
}

function frame(now) {
  const t = now / 1000, dt = Math.min(0.05, (now - (lastFrame || now)) / 1000); lastFrame = now
  if (snipping && sel) {
    // the drawn box chases the pointer with a critically-damped ease: smooth at any mouse speed or refresh rate
    const target = norm(sel)
    if (!disp || reduced) disp = { ...target }
    else { const k = 1 - Math.exp(-dt * 32); for (const key in target) disp[key] += (target[key] - disp[key]) * k }
    let { x0, y0, x1, y1 } = disp
    // wobble: lively while dragging (more when you move fast), a jelly spring on release, then a calm idle wobble
    speed *= 0.9
    let amp = dragging ? 0.8 + Math.min(2, speed * 0.008) : 0.6
    if (released) {
      const u = (now - releaseAt) / 1000
      const spring = Math.exp(-u * 7) * Math.cos(u * 18)                    // damped overshoot
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 1 + spring * 0.025
      x0 = cx + (x0 - cx) * k; x1 = cx + (x1 - cx) * k; y0 = cy + (y0 - cy) / k; y1 = cy + (y1 - cy) / k
      amp += Math.exp(-u * 4) * 2
    }
    if (reduced) amp = 0
    const d = jellyPath(x0, y0, x1, y1, t, amp)
    holePath.setAttribute('d', `M0,0H${innerWidth}V${innerHeight}H0Z ` + d); edge.setAttribute('d', d); edgeGlow.setAttribute('d', d)
    if (dragging) {
      sizeEl.style.opacity = 1; sizeEl.textContent = `${Math.round(x1 - x0)} × ${Math.round(y1 - y0)}`
      sizeEl.style.left = Math.min(W - 90, x1 + 10) + 'px'; sizeEl.style.top = Math.min(H - 30, y1 + 10) + 'px'
    } else sizeEl.style.opacity = 0
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
const norm = s => ({ x0: Math.min(s.x0, s.x1), y0: Math.min(s.y0, s.y1), x1: Math.max(s.x0, s.x1), y1: Math.max(s.y0, s.y1) })

// ---------- selecting ----------
addEventListener('pointerdown', e => {
  if (!snipping || e.button !== 0 || (e.target instanceof Node && panel.contains(e.target))) return
  api.stop(); stopVoice(); closePanel(); disp = null
  sel = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY }
  dragging = true; released = false; lastPt = [e.clientX, e.clientY]; hint.style.opacity = 0
})
addEventListener('pointermove', e => {
  if (!snipping || !dragging) return
  sel.x1 = e.clientX; sel.y1 = e.clientY
  speed = Math.max(speed, Math.hypot(e.clientX - lastPt[0], e.clientY - lastPt[1]) * 6); lastPt = [e.clientX, e.clientY]
})
addEventListener('pointerup', async () => {
  if (!dragging) return
  dragging = false
  const r = norm(sel)
  if (r.x1 - r.x0 < 8 || r.y1 - r.y0 < 8) { sel = disp = null; holePath.setAttribute('d', fullDim()); clearEdge(); hint.style.opacity = 1; return }
  released = true; releaseAt = performance.now()
  // the character's intro starts right away; the snip is cut out at the same time
  const cut = api.select({ x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 })
  openPanel(r)
  await cut
})

// ---------- the ask panel ----------
// drag it anywhere by its top bar (buddy + title); it stays fully on screen
{
  const head = panel.querySelector('.head')
  let grab = null
  head.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return
    e.preventDefault(); e.stopPropagation()
    const r = panel.getBoundingClientRect()
    grab = { dx: e.clientX - r.left, dy: e.clientY - r.top }
    head.setPointerCapture(e.pointerId); panel.classList.add('moving'); panel.classList.remove('pop')
  })
  head.addEventListener('pointermove', e => {
    if (!grab) return
    const w = panel.offsetWidth, h = panel.offsetHeight
    panel.style.left = Math.max(0, Math.min(innerWidth - w, e.clientX - grab.dx)) + 'px'
    panel.style.top = Math.max(0, Math.min(innerHeight - h, e.clientY - grab.dy)) + 'px'
  })
  const drop = e => { if (!grab) return; grab = null; panel.classList.remove('moving'); head.releasePointerCapture?.(e.pointerId) }
  head.addEventListener('pointerup', drop); head.addEventListener('pointercancel', drop)
}
function openPanel(r) {
  W = innerWidth; H = innerHeight
  answerEl.innerHTML = ''; answerText = ''
  cancelReveal(revealL)
  panel.classList.add('on'); panel.classList.remove('pop'); panel.style.transformOrigin = ''; void panel.offsetWidth
  const pw = panel.offsetWidth, ph = Math.min(panel.offsetHeight + 220, H * 0.86), gap = 18
  let x = r.x1 + gap, y = r.y0, origin = 'left top'
  if (x + pw > W - 12) { x = r.x0 - gap - pw; origin = 'right top' }
  if (x < 12) { x = Math.max(12, Math.min(W - pw - 12, r.x0)); y = r.y1 + gap; origin = 'left top' }
  y = Math.max(12, Math.min(H - ph - 12, y))
  panel.style.left = x + 'px'; panel.style.top = y + 'px'; panel.style.transformOrigin = origin
  panel.dataset.side = origin.startsWith('right') ? 'right' : x > r.x1 ? 'left' : 'top'
  drawShape()
  qEl.value = ''; qEl.style.height = '36px'
  const accent = getComputedStyle(root).getPropertyValue('--accent').trim()
  reveal(theme, revealL, panel, { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 }, accent, reduced, curHead).then(shown => {
    if (!shown) return
    buddy?.setState('curious'); buddy?.poke?.('bounce')
    qEl.focus()
  })
}
// ---------- shaped panels: the cloud's panel is a cloud, Claude's is a speech bubble pointing at your snip ----------
const shapePath = $('#shapePath')
function cloudPath(w, h) {
  // scalloped edge: bumps of varied size all the way round, a little outside the box
  const m = 6, pts = [[m, m], [w - m, m], [w - m, h - m], [m, h - m]]
  let d = `M${m},${m}`, n = 0
  for (let e = 0; e < 4; e++) {
    const [ax, ay] = pts[e], [bx, by] = pts[(e + 1) % 4], len = Math.hypot(bx - ax, by - ay)
    const k = Math.max(2, Math.round(len / 58))
    for (let i = 1; i <= k; i++) {
      const x = ax + (bx - ax) * i / k, y = ay + (by - ay) * i / k, seg = len / k
      const rr = seg * (0.52 + 0.1 * ((n++ * 7) % 3))
      d += ` A${rr.toFixed(1)},${rr.toFixed(1)} 0 0 1 ${x.toFixed(1)},${y.toFixed(1)}`
    }
  }
  return d + 'Z'
}
function bubblePath(w, h, side) {
  const r = 18
  if (side === 'right') return `M${r},0H${w - r}Q${w},0 ${w},${r}V30L${w + 18},44L${w},56V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`
  if (side === 'top') return `M${r},0H40L54,-18L68,0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`
  return `M${r},0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V56L-18,44L0,30V${r}Q0,0 ${r},0Z`
}
const roundRect = (w, h, r) => `M${r},0H${w - r}Q${w},0 ${w},${r}V${h - r}Q${w},${h} ${w - r},${h}H${r}Q0,${h} 0,${h - r}V${r}Q0,0 ${r},0Z`
let gemsFor = ''
function drawShape() {
  if (root.dataset.look === 'iced') {
    // the panel's own edge, strung with stones (round dots on a dashed stroke), with a few twinkling
    const w = panel.offsetWidth, h = panel.offsetHeight, d = roundRect(w, h, 18)
    shapePath.setAttribute('d', d); $('#chainA').setAttribute('d', d); $('#chainB').setAttribute('d', d)
    if (gemsFor !== w + 'x' + h) {
      gemsFor = w + 'x' + h
      const per = 2 * (w + h), gems = $('#gems'); gems.innerHTML = ''
      for (let i = 0; i < 14; i++) {
        let s = ((i + Math.random() * .6) / 14) * per, x, y
        if (s < w) { x = s; y = 0 } else if ((s -= w) < h) { x = w; y = s } else if ((s -= h) < w) { x = w - s; y = h } else { x = 0; y = h - (s - w) }
        const g = document.createElement('i'); g.style.left = x + 'px'; g.style.top = y + 'px'
        g.style.animationDelay = (Math.random() * 2.4).toFixed(2) + 's'; g.style.animationDuration = (1.8 + Math.random() * 1.4).toFixed(2) + 's'
        gems.append(g)
      }
    }
    return
  }
  $('#chainA').removeAttribute('d'); $('#chainB').removeAttribute('d')
  if (theme !== 'cloud' && theme !== 'claude') { shapePath.removeAttribute('d'); return }
  const w = panel.offsetWidth, h = panel.offsetHeight
  shapePath.setAttribute('d', theme === 'cloud' ? cloudPath(w, h) : bubblePath(w, h, panel.dataset.side))
  // the cloud's thought-bubble dots trail off toward your snip
  const side = panel.dataset.side, t1 = $('#tr1'), t2 = $('#tr2')
  const at = side === 'right' ? [[w + 16, h * .7], [w + 32, h * .7 + 18]] : side === 'top' ? [[60, -16], [44, -36]] : [[-16, h * .7], [-32, h * .7 + 18]]
  t1.setAttribute('cx', at[0][0]); t1.setAttribute('cy', at[0][1]); t2.setAttribute('cx', at[1][0]); t2.setAttribute('cy', at[1][1])
}
new ResizeObserver(drawShape).observe(panel)

function closePanel() { cancelReveal(revealL); panel.style.visibility = panel.style.opacity = ''; panel.classList.remove('on'); buddy?.setState('idle') }

function md(src) {
  // tiny, safe markdown: escape first, then code blocks, inline code, bold, headings, lists, paragraphs
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
  const blocks = String(src).split(/```/)
  return blocks.map((b, i) => {
    if (i % 2) return `<pre><code>${esc(b.replace(/^\w*\n/, ''))}</code></pre>`
    return esc(b).split(/\n{2,}/).map(par => {
      const lines = par.split('\n')
      if (lines.every(l => /^\s*([-*•]|\d+[.)])\s+/.test(l) || !l.trim()))
        return '<ul>' + lines.filter(l => l.trim()).map(l => '<li>' + inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, '')) + '</li>').join('') + '</ul>'
      if (/^#{1,4}\s/.test(par)) return '<h3>' + inline(par.replace(/^#{1,4}\s/, '')) + '</h3>'
      return '<p>' + inline(par).replace(/\n/g, '<br>') + '</p>'
    }).join('')
  }).join('')
  function inline(s) { return s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>') }
}

async function ask(question) {
  question = question.trim(); if (!question || busy) return
  busy = true; sendBtn.disabled = true; answerText = ''; spoken = 0; stopVoice()
  const q = document.createElement('p'); q.className = 'msg q'; q.textContent = question
  answerNode = document.createElement('div'); answerNode.className = 'msg a'
  answerNode.innerHTML = '<span class="thinking" aria-label="Thinking"><i></i><i></i><i></i></span>'
  answerEl.append(q, answerNode); answerEl.scrollTop = answerEl.scrollHeight
  buddy?.setState('curious')
  qEl.value = ''; qEl.style.height = '36px'
  await api.ask(question)
}
api.onChunk(t => {
  answerText += t
  answerNode.innerHTML = md(answerText)
  speakNew()
  answerEl.scrollTop = answerEl.scrollHeight
  buddy?.setState('happy')
})
api.onDone(() => { speakNew(true); busy = false; sendBtn.disabled = false; buddy?.setState('proud'); setTimeout(() => buddy?.setState('idle'), 1600); qEl.focus() })
api.onError(msg => {
  busy = false; sendBtn.disabled = false
  answerNode.className = 'msg a err'; answerNode.textContent = msg
  buddy?.setState('sad')
})

$('#chips').addEventListener('click', e => { if (e.target.classList.contains('chip')) ask(e.target.textContent) })
sendBtn.onclick = () => ask(qEl.value)
qEl.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(qEl.value) } })
qEl.addEventListener('input', () => { const h = qEl.offsetHeight; qEl.style.transition = 'none'; qEl.style.height = '36px'; const want = Math.min(140, qEl.scrollHeight); qEl.style.height = h + 'px'; void qEl.offsetHeight; qEl.style.transition = ''; qEl.style.height = want + 'px' })
addEventListener('buddy-land', () => { buddy?.setState('happy'); buddy?.poke?.('bounce'); setTimeout(() => buddy?.setState('curious'), 900) })
$('#close').onclick = close
$('#copyA').onclick = () => api.copyText(answerText)
$('#copyS').onclick = () => api.copyImage()
$('#again').onclick = () => { stopVoice(); api.stop(); closePanel(); sel = disp = null; holePath.setAttribute('d', fullDim()); clearEdge(); hint.style.opacity = 1 }
addEventListener('keydown', e => { if (snipping && e.key === 'Escape') close() })
