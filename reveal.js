// Per-personality look and "reveal" for the ask panel: after you snip, the buddy's character plays a short
// intro where the panel will appear (a cloud pops and spins away, cards fan out, bats fly...), then the panel
// enters in that character's own way. Pure Web Animations: nothing runs once it's done.

import { poof, cancel3d } from './reveal3d.js'
import { createAvatar } from './vendor/avatar-web.js'
import { createHead } from './drawn.js'

// ---------- words and colours for each character ----------
export const THEMES = {
  buddy:  { title: 'What do you want to know?',     ph: 'Ask anything about it…',          send: 'Ask' },
  cloud:  { title: 'Ooh, what’s floating up here?',  ph: 'Whisper a question to the cloud…', send: 'Float it', accent: '#4f7cff' },
  joker:  { title: 'Wanna hear a joke about it?',   ph: 'Go on, ask me anything…',          send: 'Deal' },
  batman: { title: 'What do you need?',             ph: 'Tell me what you see…',            send: 'Investigate' },
  spider: { title: 'Spider-sense is tingling…',     ph: 'What’s the situation?',            send: 'Sling it' },
  claude: { title: 'What should we figure out?',    ph: 'Ask me to think it through…',      send: 'Think' },
  rocker: { title: 'Let’s rock. What is it?',       ph: 'Shout your question…',             send: 'Rock on' },
  doom:   { title: 'Speak.',                        ph: 'State your query, mortal…',        send: 'Command' },
}
export const themeOf = p => THEMES[p] ? p : 'buddy'

// ---------- small helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rnd = (a, b) => a + Math.random() * (b - a)
function put(L, html, x, y, css = '') {
  const e = document.createElement('div')
  e.className = 'rv'; e.innerHTML = html
  e.style.cssText = `left:${x}px;top:${y}px;${css}`
  L.append(e); return e
}
// animate, then remove the element when it finishes (or is cancelled)
function play(e, frames, opts) {
  const a = e.animate(frames, { fill: 'both', ...opts })
  a.finished.then(() => e.remove(), () => e.remove())
  return a
}
const C = 'translate(-50%,-50%)'

// ---------- the big buddy: your own cursor head, drawn large, acting out the reveal ----------
let big = null      // { avatar, raf } while one is on screen
function dropBig() { if (!big) return; cancelAnimationFrame(big.raf); try { big.avatar?.destroy?.() } catch {}; big = null }

function makeBig(L, head, b, size) {
  dropBig()
  const wrap = put(L, '', b.x, b.y, `width:${size}px;height:${size}px;transform:${C};perspective:1000px`)
  const tilt = document.createElement('div'); tilt.style.cssText = 'width:100%;height:100%;transform-style:preserve-3d'
  const inner = document.createElement('div'); inner.style.cssText = 'width:100%;height:100%;filter:drop-shadow(0 14px 18px rgba(0,0,0,.35))'
  tilt.append(inner); wrap.append(tilt)
  let avatar = null
  try { avatar = createHead(createAvatar, inner, head, { size, state: 'idle', lookAt: [0, 0] }); avatar.setLookAt?.([0, 0]) } catch {}
  big = { avatar, raf: 0 }
  return { wrap, tilt, inner, avatar }
}
const hexLum = h => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return 1; const n = parseInt(m[1], 16); return ((n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11) / 255 }
// the eyes are the dark filled shapes of the face, taller than the mouth
function findEyes(svg) {
  return [...svg.querySelectorAll('path')].filter(p => {
    if (p.closest('defs') || !(p.getAttribute('d') || '').length) return false
    const f = p.getAttribute('fill') || p.parentNode.getAttribute?.('fill'); if (!f || f === 'none' || hexLum(f) > .3) return false
    const r = p.getBBox(); return r.height > 18 && r.width < 80 && r.height < 110
  })
}
/** one eye closes into a happy ^ for `ms`, the head tilts, and a sparkle pops by the eye */
function wink(L, big3, ms = 460) {
  const svg = big3.inner.querySelector('svg'); if (!svg) return sleep(ms)
  const lid = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  lid.setAttribute('fill', 'none'); lid.setAttribute('stroke-linecap', 'round'); svg.append(lid)
  let hidden = null, placed = false
  const t0 = performance.now()
  big3.tilt.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(-9deg) translateY(-4px)', offset: .25 }, { transform: 'rotate(-9deg) translateY(-4px)', offset: .75 }, { transform: 'rotate(0deg)' }],
    { duration: ms + 160, easing: 'cubic-bezier(.3,1.4,.5,1)' })
  return new Promise(res => {
    const step = now => {
      const eyes = findEyes(svg)
      if (eyes.length) {
        const e = eyes.reduce((a, b) => (a.getBBox().x > b.getBBox().x ? a : b))     // the eye on the viewer's right
        if (hidden && hidden !== e) hidden.style.opacity = ''
        hidden = e; e.style.opacity = '0'
        const r = e.getBBox(), cx = r.x + r.width / 2, cy = r.y + r.height * .55, w = Math.max(r.width, 26) * .75
        lid.setAttribute('d', `M${cx - w},${cy + 4} Q${cx},${cy - r.height * .42} ${cx + w},${cy + 4}`)
        lid.setAttribute('stroke', e.getAttribute('fill') || e.parentNode.getAttribute('fill')); lid.setAttribute('stroke-width', Math.max(9, r.width * .32))
        if (!placed) {
          placed = true
          const sb = svg.getBoundingClientRect(), k = sb.width / 300
          const sp = put(L, '✦', sb.left + (cx + 150) * k + 34 * k, sb.top + (r.y + 150) * k - 18 * k, `font:700 ${34 * k}px/1 'Segoe UI Symbol',system-ui;color:#ffd84a;text-shadow:0 0 10px #ffe680`)
          play(sp, [{ transform: `${C} scale(0) rotate(0deg)`, opacity: 0 }, { transform: `${C} scale(1.3) rotate(90deg)`, opacity: 1, offset: .35 },
            { transform: `${C} scale(.2) rotate(180deg)`, opacity: 0 }], { duration: 620, easing: 'ease-out' })
        }
      }
      if (now - t0 < ms && !done) big.raf = requestAnimationFrame(step)
      else finish()
    }
    // ends on a timer too, so the wink can never hold up the reveal (frames pause when a window is hidden)
    let done = false
    const finish = () => { if (done) return; done = true; if (big) cancelAnimationFrame(big.raf); if (hidden) hidden.style.opacity = ''; lid.remove(); res() }
    setTimeout(finish, ms + 40)
    if (big) big.raf = requestAnimationFrame(step)
  })
}
/** a small, quick glint on the corner of the smile: a tiny four-point star with a flash, like a shiny grin "ting" */
function shinySmile(L, big3) {
  const svg = big3.inner.querySelector('svg'); if (!svg) return
  const sb = svg.getBoundingClientRect(), k = sb.width / 300
  const eyes = findEyes(svg).map(e => e.getBBox())
  let mx = 0, my = 40
  if (eyes.length >= 2) {
    const l = eyes.reduce((a, e) => (e.x < a.x ? e : a)), r = eyes.reduce((a, e) => (e.x > a.x ? e : a))
    mx = (l.x + r.x + r.width) / 2; my = Math.max(l.y + l.height, r.y + r.height) + (r.x - l.x) * .42
  }
  const X = sb.left + (mx + 150) * k + 20 * k, Y = sb.top + (my + 150) * k - 6 * k     // right corner of the smile
  const s = 22 * k
  const star = put(L, `<svg width="${s}" height="${s}" viewBox="-10 -10 20 20"><path d="M0,-10 Q.8,-.8 10,0 Q.8,.8 0,10 Q-.8,.8 -10,0 Q-.8,-.8 0,-10Z" fill="#fff"/></svg>`, X, Y,
    `filter:drop-shadow(0 0 ${3 * k}px #fff) drop-shadow(0 0 ${7 * k}px #fff3b0)`)
  play(star, [{ transform: `${C} scale(0) rotate(-30deg)`, opacity: 0 }, { transform: `${C} scale(1.2) rotate(15deg)`, opacity: 1, offset: .22 },
    { transform: `${C} scale(1) rotate(25deg)`, opacity: 1, offset: .5 }, { transform: `${C} scale(0) rotate(60deg)`, opacity: 0 }], { duration: 560, easing: 'cubic-bezier(.2,.8,.3,1)' })
  const flash = put(L, '', X, Y, `width:${10 * k}px;height:${10 * k}px;border-radius:50%;background:#fff;box-shadow:0 0 ${10 * k}px ${4 * k}px rgba(255,255,255,.8)`)
  play(flash, [{ transform: `${C} scale(.2)`, opacity: 0 }, { transform: `${C} scale(1)`, opacity: .9, offset: .2 }, { transform: `${C} scale(1.8)`, opacity: 0 }], { duration: 300 })
}
/** a full 360° turn: the head's own turn plus a 3D swing of the whole head */
async function spin360(big3, ms = 760) {
  big3.avatar?.poke?.('spin', 1)
  const real3d = !!big3.inner.querySelector('canvas')          // a 3D model turns for real; flat heads get a 3D swing
  big3.tilt.animate(real3d ? [{ transform: 'scale(1)' }, { transform: 'scale(1.08) translateY(-8px)', offset: .5 }, { transform: 'scale(1)' }]
    : [{ transform: 'rotateY(0deg) scale(1)' }, { transform: 'rotateY(180deg) scale(1.08)', offset: .5 }, { transform: 'rotateY(360deg) scale(1)' }],
    { duration: ms, easing: 'cubic-bezier(.55,0,.35,1)' })
  await sleep(ms)
}
function vanish(L, big3, b, size, style, A) {
  big3.wrap.getAnimations().forEach(a => a.commitStyles?.())
  const a = big3.wrap.animate([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(6px)', transform: `${C} scale(${style === 'voxel' ? .6 : 1.3})` }],
    { duration: 200, easing: 'ease-in', fill: 'forwards' })
  a.finished.then(() => { dropBig(); big3.wrap.remove() }, () => {})
  try { poof(L.parentNode, b.x, b.y, size, style, A) } catch {}
}

// ---------- the intros ----------
// each gets the layer, the panel's box {x, y, w, h} (centre x/y), the accent and where the snip is;
// it resolves when the panel should start to appear (the tail of the effect keeps playing after that)
const INTROS = {
  // your cloud, big: floats out of the snip, winks at you, does a full turn and goes poof
  async cloud(L, b, A, snip, head) {
    const size = Math.min(260, b.w * .8)
    const big3 = makeBig(L, head, b, size)
    const dx = snip.x - b.x, dy = snip.y - b.y
    big3.wrap.animate([
      { transform: `${C} translate(${dx}px,${dy}px) scale(.12)`, opacity: 0 },
      { transform: `${C} translate(${dx * .45}px,${dy * .45 - 90}px) scale(.75) rotate(-8deg)`, opacity: 1, offset: .55 },
      { transform: `${C} translate(0,-6px) scale(1.06) rotate(3deg)`, offset: .82 },
      { transform: `${C} scale(1)` }], { duration: 720, easing: 'cubic-bezier(.25,.8,.25,1)', fill: 'forwards' })
    big3.inner.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' }], { duration: 1500, iterations: Infinity, easing: 'ease-in-out' })
    await sleep(820)
    await wink(L, big3, 480)
    await sleep(120)
    await spin360(big3, 760)
    vanish(L, big3, b, size, 'cloud', A)
    await sleep(140)
  },

  // your own head, big: zooms in from the side on speed lines and skids to a stop in a puff of dust,
  // flashes a shiny grin, winks, then hops and tumbles across the screen, shrinking along a trail of
  // stars, and lands in the panel's own header as its little buddy
  async buddy(L, b, A, snip, head) {
    const size = Math.min(250, b.w * .78)
    const dir = snip.x <= b.x ? 1 : -1                    // arrive from the snip's side
    const big3 = makeBig(L, head, b, size)
    const slotEl = document.querySelector('#buddy'); if (slotEl) slotEl.style.opacity = '0'
    // 1) zoom in and skid to a stop
    const far = (dir > 0 ? b.x + size : innerWidth - b.x + size) + 40
    big3.wrap.animate([
      { transform: `${C} translateX(${-dir * far}px) scale(1.35,.82)`, filter: 'blur(6px)' },
      { transform: `${C} translateX(${dir * 34}px) rotate(${dir * 13}deg) scale(.94,1.06)`, filter: 'blur(0)', offset: .55 },
      { transform: `${C} translateX(${-dir * 10}px) rotate(${-dir * 5}deg)`, offset: .78 },
      { transform: `${C}` }], { duration: 640, easing: 'cubic-bezier(.12,.8,.25,1)', fill: 'forwards' })
    for (let i = 0; i < 9; i++) {
      const y = b.y + (Math.random() - .5) * size * .75, len = 60 + Math.random() * 140
      const line = put(L, '', b.x - dir * (size * .5 + 30), y, `width:${len}px;height:${2 + Math.random() * 3}px;border-radius:9px;background:linear-gradient(${dir > 0 ? 90 : 270}deg,transparent,${i % 3 ? '#fff' : A})`)
      play(line, [{ transform: `${C} translateX(${-dir * 300}px) scaleX(.2)`, opacity: 0 }, { transform: `${C} translateX(0) scaleX(1)`, opacity: .9, offset: .45 },
        { transform: `${C} translateX(${dir * 60}px) scaleX(.1)`, opacity: 0 }], { duration: 520, delay: i * 18, easing: 'ease-out' })
    }
    setTimeout(() => {                                    // dust kicked up by the skid
      for (let i = 0; i < 8; i++) {
        const d = put(L, '', b.x - dir * size * .38 + (Math.random() - .5) * size * .3, b.y + size * .5,
          `width:${18 + Math.random() * 22}px;height:${18 + Math.random() * 22}px;border-radius:50%;background:rgba(210,200,190,.55)`)
        play(d, [{ transform: `${C} scale(.3)`, opacity: .8 }, { transform: `${C} translate(${-dir * (40 + Math.random() * 80)}px,${-Math.random() * 18}px) scale(1.5)`, opacity: 0 }],
          { duration: 480 + Math.random() * 200, easing: 'ease-out' })
      }
    }, 220)
    await sleep(700)
    // 2) a shiny grin, then a wink
    shinySmile(L, big3)
    await sleep(380)
    await wink(L, big3, 440)
    // 3) hop, tumble and fly into the panel's header, leaving stars behind
    const slot = slotEl?.getBoundingClientRect()
    const tx = slot ? slot.left + slot.width / 2 - b.x : -b.w / 2 + 30, ty = slot ? slot.top + slot.height / 2 - b.y : -b.h / 2 + 30
    const end = Math.max(.1, (slot?.width || 34) / (size * .8))
    big3.wrap.getAnimations().forEach(a => a.cancel())
    const fly = big3.wrap.animate([
      { transform: `${C} scale(1)` },
      { transform: `${C} translateY(14px) scale(1.12,.86)`, offset: .14 },                                       // crouch
      { transform: `${C} translate(${tx * .35}px,${ty * .35 - 150}px) rotate(${-dir * 200}deg) scale(.7)`, offset: .55 },
      { transform: `${C} translate(${tx}px,${ty}px) rotate(${-dir * 720}deg) scale(${end})` }],
      { duration: 760, easing: 'cubic-bezier(.45,0,.3,1)', fill: 'forwards' })
    const trail = setInterval(() => {
      const r = big3.wrap.getBoundingClientRect(); if (!r.width) return
      const st = put(L, '✦', r.left + r.width / 2, r.top + r.height / 2, `font:700 ${10 + Math.random() * 14}px/1 'Segoe UI Symbol',system-ui;color:${Math.random() < .5 ? '#ffe27a' : A};text-shadow:0 0 8px #fff3b0`)
      play(st, [{ transform: `${C} scale(1) rotate(0deg)`, opacity: 1 }, { transform: `${C} translate(${(Math.random() - .5) * 40}px,${10 + Math.random() * 30}px) scale(0) rotate(180deg)`, opacity: 0 }], { duration: 600 })
    }, 34)
    fly.finished.then(() => {
      clearInterval(trail); dropBig(); big3.wrap.remove()
      if (slotEl) slotEl.style.opacity = ''
      dispatchEvent(new CustomEvent('buddy-land'))        // the panel's little head does a happy bounce
    }, () => { clearInterval(trail); if (slotEl) slotEl.style.opacity = '' })
    await sleep(380)                                      // the panel opens while the head is still flying in
  },

  async joker(L, b, A) {
    const suits = [['♠', '#1d1d1d'], ['♥', '#d22'], ['♣', '#1d1d1d'], ['♦', '#d22'], ['🃏', A]]
    suits.forEach(([s, col], i) => {
      const fan = (i - 2) * 16
      const card = put(L, `<span style="color:${col}">${s}</span>`, b.x, b.y,
        'width:58px;height:84px;border-radius:7px;background:#fff;border:2px solid #2a1b3d;display:grid;place-items:center;font-size:30px;box-shadow:0 6px 14px rgba(0,0,0,.4);transform-origin:50% 120%')
      play(card, [
        { transform: `${C} rotate(0deg) scale(.3)`, opacity: 0 },
        { transform: `${C} rotate(${fan}deg) scale(1)`, opacity: 1, offset: .35 },
        { transform: `${C} rotate(${fan}deg) scale(1)`, opacity: 1, offset: .55 },
        { transform: `${C} translate(${(i - 2) * 170}px,${rnd(-160, 160)}px) rotate(${fan * 8}deg) scale(.6)`, opacity: 0 },
      ], { duration: 1100, delay: i * 40, easing: 'cubic-bezier(.4,0,.2,1)' })
    })
    const ha = put(L, 'HA HA HA!', b.x, b.y - 90, `font:900 28px/1 'Segoe UI Black',system-ui;color:${A};-webkit-text-stroke:1.5px #2a1b3d;white-space:nowrap`)
    play(ha, [{ transform: `${C} scale(.4) rotate(-8deg)`, opacity: 0 }, { transform: `${C} scale(1.15) rotate(4deg)`, opacity: 1, offset: .3 },
      { transform: `${C} scale(1) rotate(-3deg)`, opacity: 1, offset: .7 }, { transform: `${C} translateY(-30px)`, opacity: 0 }], { duration: 1100 })
    await sleep(620)
  },

  async batman(L, b, A, snip) {
    const smoke = put(L, '', b.x, b.y, 'width:120px;height:120px;border-radius:50%;background:radial-gradient(circle,#05060a 30%,rgba(5,6,10,.7) 60%,transparent 72%)')
    play(smoke, [{ transform: `${C} scale(.3)`, opacity: 0 }, { transform: `${C} scale(3.6)`, opacity: .95, offset: .45 },
      { transform: `${C} scale(4.4)`, opacity: 0 }], { duration: 1200, easing: 'ease-in-out' })
    for (let i = 0; i < 14; i++) {
      const sx = snip.x + rnd(-40, 40), sy = snip.y + rnd(-40, 40)
      const bat = put(L, '🦇', sx, sy, `font-size:${rnd(20, 34)}px;filter:brightness(.3) drop-shadow(0 0 2px ${A})`)
      const ex = b.x + rnd(-260, 260), ey = b.y + rnd(-220, 220)
      play(bat, [{ transform: `${C} scale(.3)`, opacity: 0 }, { opacity: 1, offset: .2 },
        { transform: `${C} translate(${ex - sx}px,${ey - sy}px) scale(1) rotate(${rnd(-25, 25)}deg)`, opacity: 0 }],
        { duration: rnd(700, 1000), delay: i * 25, easing: 'cubic-bezier(.3,.6,.3,1)' })
    }
    await sleep(560)
  },

  async spider(L, b, A, snip) {
    const top = b.y - b.h / 2
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('class', 'rv'); svg.style.cssText = 'left:0;top:0;width:100%;height:100%;overflow:visible'
    const line = document.createElementNS(ns, 'path')
    const len = Math.hypot(b.x - snip.x, top - snip.y)
    line.setAttribute('d', `M${snip.x},${snip.y} Q${(snip.x + b.x) / 2},${Math.min(snip.y, top) - 60} ${b.x},${top}`)
    line.setAttribute('stroke', '#f4f4f4'); line.setAttribute('stroke-width', '2.5'); line.setAttribute('fill', 'none')
    line.style.strokeDasharray = len * 1.4; svg.append(line)
    // web: spokes + rings
    const web = document.createElementNS(ns, 'g'); web.setAttribute('stroke', '#f4f4f4'); web.setAttribute('fill', 'none'); web.setAttribute('stroke-width', '1.6')
    const R = Math.min(170, b.w * 0.55)
    let d = ''
    for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; d += `M${b.x},${b.y}L${b.x + Math.cos(a) * R},${b.y + Math.sin(a) * R}` }
    for (let r = R / 4; r <= R + 1; r += R / 4) {
      for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI * 2; d += `${i ? 'L' : 'M'}${b.x + Math.cos(a) * r},${b.y + Math.sin(a) * r}` }
    }
    const wp = document.createElementNS(ns, 'path'); wp.setAttribute('d', d); web.append(wp); web.style.transformOrigin = `${b.x}px ${b.y}px`
    svg.append(web); L.append(svg)
    line.animate([{ strokeDashoffset: len * 1.4 }, { strokeDashoffset: 0 }], { duration: 260, easing: 'ease-out', fill: 'both' })
    web.animate([{ transform: 'scale(0) rotate(-40deg)', opacity: 0 }, { transform: 'scale(1) rotate(0deg)', opacity: .9, offset: .4 },
      { transform: 'scale(1.05)', opacity: .9, offset: .7 }, { transform: 'scale(1.3)', opacity: 0 }], { duration: 1000, delay: 200, fill: 'both' })
    play(svg, [{ opacity: 1 }, { opacity: 1, offset: .8 }, { opacity: 0 }], { duration: 1300 })
    await sleep(480)
  },

  // the pixel critter, big: builds up line by line out of the snip, thinks (✻ spinning, dots typing),
  // gets the idea, does a full turn and shatters into 3D pixels
  async claude(L, b, A, snip, head) {
    const size = Math.min(250, b.w * .78)
    const big3 = makeBig(L, head, b, size)
    const dx = snip.x - b.x, dy = snip.y - b.y
    big3.wrap.animate([{ transform: `${C} translate(${dx}px,${dy}px) scale(.3)` }, { transform: `${C} translate(0,-10px) scale(1.04)`, offset: .75 }, { transform: `${C} scale(1)` }],
      { duration: 620, easing: 'cubic-bezier(.3,.9,.3,1)', fill: 'forwards' })
    big3.inner.animate([{ clipPath: 'inset(100% -40% -40% -40%)' }, { clipPath: 'inset(-40% -40% -40% -40%)' }], { duration: 560, easing: 'steps(9, end)' })
    await sleep(640)
    // thinking: eyes up, a spinning ✻ above, three dots typing below
    big3.avatar?.setLookAt?.([0.35, 0.8]); big3.avatar?.setState?.('curious')
    const star = put(L, '✻', b.x, b.y - size * .62, `font:400 ${size * .3}px/1 'Segoe UI Symbol',system-ui;color:#f08a62;text-shadow:0 0 18px rgba(240,138,98,.7)`)
    const spinA = star.animate([{ transform: `${C} rotate(0deg)` }, { transform: `${C} rotate(360deg)` }], { duration: 900, iterations: Infinity })
    star.animate([{ opacity: 0, scale: .2 }, { opacity: 1, scale: 1 }], { duration: 260, easing: 'cubic-bezier(.3,1.6,.5,1)', fill: 'forwards' })
    const dots = put(L, '<i></i><i></i><i></i>', b.x, b.y + size * .6, 'display:flex;gap:8px;transform:' + C)
    dots.querySelectorAll('i').forEach((d, k) => {
      d.style.cssText = 'width:10px;height:10px;border-radius:2px;background:#f08a62;display:block'
      d.animate([{ transform: 'translateY(0)', opacity: .35 }, { transform: 'translateY(-8px)', opacity: 1 }, { transform: 'translateY(0)', opacity: .35 }], { duration: 600, delay: k * 120, iterations: Infinity })
    })
    big3.avatar?.poke?.('nod', 2)
    await sleep(900)
    // got it: the ✻ flares, the critter lights up
    spinA.cancel(); dots.remove()
    big3.avatar?.setLookAt?.([0, 0]); big3.avatar?.setState?.('excited')
    play(star, [{ transform: `${C} scale(1) rotate(0deg)`, opacity: 1 }, { transform: `${C} scale(2.2) rotate(120deg)`, opacity: 1, offset: .4 }, { transform: `${C} scale(3) rotate(200deg)`, opacity: 0 }],
      { duration: 520, easing: 'ease-out' })
    big3.tilt.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1) translateY(-10px)', offset: .4 }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' })
    await sleep(420)
    await spin360(big3, 700)
    vanish(L, big3, b, size, 'voxel', '#f08a62')
    await sleep(160)
  },

  async rocker(L, b, A) {
    const flash = put(L, '', 0, 0, 'width:100%;height:100%;background:#fff')
    play(flash, [{ opacity: 0 }, { opacity: .55, offset: .15 }, { opacity: 0, offset: .35 }, { opacity: .3, offset: .5 }, { opacity: 0 }], { duration: 420 })
    const bolt = put(L, `<svg width="90" height="160" viewBox="0 0 90 160"><path d="M55 0 10 88h30L25 160 85 58H52L70 0z" fill="#ffd23f" stroke="#111" stroke-width="4" stroke-linejoin="round"/></svg>`,
      b.x, b.y - 40, 'filter:drop-shadow(0 0 14px #ffd23f)')
    play(bolt, [{ transform: `${C} translateY(-240px) scale(.8)`, opacity: 0 }, { transform: `${C} translateY(0) scale(1.1)`, opacity: 1, offset: .25 },
      { transform: `${C} scale(1)`, opacity: 1, offset: .6 }, { transform: `${C} scale(1.6)`, opacity: 0 }], { duration: 750, easing: 'ease-in' })
    const txt = put(L, '✌ ROCK!', b.x, b.y + 70, `font:900 34px/1 Impact,'Segoe UI Black',system-ui;color:${A};-webkit-text-stroke:1.5px #111;white-space:nowrap;letter-spacing:2px`)
    play(txt, [{ transform: `${C} scale(2.4) rotate(-10deg)`, opacity: 0 }, { transform: `${C} scale(1) rotate(-4deg)`, opacity: 1, offset: .25 },
      { transform: `${C} scale(1) rotate(-4deg)`, opacity: 1, offset: .7 }, { transform: `${C} scale(.8) rotate(-4deg)`, opacity: 0 }], { duration: 900, delay: 120 })
    await sleep(300)
  },

  async doom(L, b, A) {
    const plate = (dir) => put(L, '', b.x, b.y + dir * b.h / 4, `width:${b.w + 40}px;height:${b.h / 2 + 10}px;` +
      'background:repeating-linear-gradient(90deg,rgba(255,255,255,.04) 0 2px,transparent 2px 6px),linear-gradient(#5b616b,#2c3036);' +
      'border:3px solid #1a1c20;box-shadow:inset 0 0 0 2px #7a818c,0 8px 20px rgba(0,0,0,.5);' +
      `background-clip:padding-box;border-radius:${dir < 0 ? '10px 10px 0 0' : '0 0 10px 10px'}`)
    const up = plate(-1), dn = plate(1)
    const shut = (e, dir) => play(e, [
      { transform: `${C} translateY(${dir * (b.h / 2 + 120)}px)`, opacity: 0 },
      { transform: `${C} translateY(0)`, opacity: 1, offset: .22 },
      { transform: `${C} translateY(${-dir * 4}px)`, opacity: 1, offset: .27 },
      { transform: `${C} translateY(0)`, opacity: 1, offset: .58 },
      { transform: `${C} translateY(${dir * (b.h / 2 + 60)}px)`, opacity: 0 },
    ], { duration: 1150, easing: 'cubic-bezier(.6,0,.4,1)' })
    shut(up, -1); shut(dn, 1)
    const spark = put(L, '', b.x, b.y, `width:${b.w}px;height:4px;background:${A};box-shadow:0 0 18px 4px ${A}`)
    play(spark, [{ transform: `${C} scaleX(0)`, opacity: 0, offset: 0 }, { transform: `${C} scaleX(0)`, opacity: 0, offset: .22 },
      { transform: `${C} scaleX(1)`, opacity: 1, offset: .3 }, { transform: `${C} scaleX(1)`, opacity: 0, offset: .6 }, { opacity: 0 }], { duration: 1150 })
    await sleep(640)
  },
}

// ---------- how the panel itself arrives ----------
const ENTER = {
  buddy:  [[{ transform: 'translateY(12px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, 'cubic-bezier(.2,1.3,.4,1)'],
  cloud:  [[{ transform: 'perspective(1100px) rotateX(14deg) translateY(18px) scale(.9)', filter: 'blur(8px)', opacity: 0 },
    { transform: 'none', filter: 'blur(0)', opacity: 1 }], 720, 'cubic-bezier(.16,1,.3,1)'],
  joker:  [[{ transform: 'perspective(900px) rotateY(90deg)', opacity: 0 }, { transform: 'perspective(900px) rotateY(-12deg)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], 480, 'ease-out'],
  batman: [[{ filter: 'blur(10px) brightness(0)', opacity: 0, transform: 'scale(.97)' }, { filter: 'none', opacity: 1, transform: 'none' }], 520, 'ease-out'],
  spider: [[{ transform: 'translateY(-90px) rotate(-7deg)', opacity: 0 }, { transform: 'translateY(6px) rotate(4deg)', opacity: 1, offset: .45 },
    { transform: 'rotate(-2deg)', offset: .75 }, { transform: 'none', opacity: 1 }], 700, 'ease-out', 'top center'],
  claude: [[{ clipPath: 'inset(0 0 100% 0 round 14px)', opacity: .4 }, { clipPath: 'inset(0 0 0% 0 round 14px)', opacity: 1 }], 460, 'cubic-bezier(.3,.8,.3,1)'],
  rocker: [[{ transform: 'scale(1.25)', opacity: 0 }, { transform: 'scale(.97) translateX(-6px)', opacity: 1, offset: .35 }, { transform: 'translateX(6px)', offset: .5 },
    { transform: 'translateX(-3px)', offset: .7 }, { transform: 'none', opacity: 1 }], 520, 'ease-out'],
  doom:   [[{ clipPath: 'inset(50% 0 50% 0)', opacity: 1 }, { clipPath: 'inset(0% 0 0% 0)', opacity: 1 }], 420, 'cubic-bezier(.6,0,.2,1)'],
}

let gen = 0
/** clear any intro still playing (a new snip started, or the panel closed) */
export function cancelReveal(L) { gen++; cancel3d(); dropBig(); document.querySelector('#buddy')?.style.removeProperty('opacity'); L.getAnimations?.({ subtree: true }).forEach(a => a.cancel()); L.replaceChildren() }

/** play the character's intro at the panel's spot, then bring the panel in. Resolves when the panel is shown. */
export async function reveal(kind, L, panel, snip, accent, reduced, head) {
  kind = themeOf(kind)
  const my = ++gen
  const r = panel.getBoundingClientRect()
  const box = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
  panel.style.visibility = 'hidden'; panel.style.opacity = '0'      // (the header's mini head ignores visibility)
  if (!reduced) { try { await INTROS[kind](L, box, accent, snip, head) } catch {} }
  if (my !== gen) return false
  panel.style.visibility = ''; panel.style.opacity = ''
  if (!reduced) {
    const [frames, duration, easing, origin] = ENTER[kind]
    if (origin) panel.style.transformOrigin = origin
    panel.animate(frames, { duration, easing })
  }
  return true
}
