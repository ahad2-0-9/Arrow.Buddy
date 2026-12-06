// Real-time 3D reveals for the snip panel (three.js, bundled in vendor/). One transparent WebGL canvas over the
// screen, created once and reused; it only renders while a reveal is playing.
import * as T from './vendor/three.js'

// ---------- the stage ----------
let stage = null, rafId = 0, runGen = 0
function getStage() {
  if (stage) return stage
  const canvas = document.createElement('canvas')
  canvas.id = 'reveal3d'
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none'
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(32, 1, 0.1, 100)
  camera.position.set(0, 0, 14)
  stage = { canvas, renderer, scene, camera }
  return stage
}
function fit() {
  const { renderer, camera } = stage
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2))
  renderer.setSize(innerWidth, innerHeight, false)
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix()
}
// world units per screen pixel on the z = 0 plane, and screen px → world point on that plane
const unitsPerPx = () => 2 * Math.tan(T.MathUtils.degToRad(stage.camera.fov / 2)) * stage.camera.position.z / innerHeight
const toWorld = (x, y) => { const k = unitsPerPx(); return new T.Vector3((x - innerWidth / 2) * k, -(y - innerHeight / 2) * k, 0) }

function disposeTree(o) {
  o.traverse(n => { n.geometry?.dispose?.(); const m = n.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose?.() }) })
}
/** stop whatever is playing and clear the stage */
export function cancel3d() {
  runGen++; cancelAnimationFrame(rafId)
  if (!stage) return
  for (const c of [...stage.scene.children]) { stage.scene.remove(c); disposeTree(c) }
  stage.renderer.clear(); stage.canvas.style.display = 'none'
}
/** run update(t) every frame until it returns false; then clear */
function run(host, update) {
  cancelAnimationFrame(rafId)
  const s = getStage(), my = ++runGen
  if (s.canvas.parentNode !== host) host.append(s.canvas)
  fit(); s.canvas.style.display = 'block'
  const t0 = performance.now()
  const tick = now => {
    if (my !== runGen) return
    const t = (now - t0) / 1000
    const keep = update(t)
    s.renderer.render(s.scene, s.camera)
    if (keep === false) { cancel3d(); return }
    rafId = requestAnimationFrame(tick)
  }
  rafId = requestAnimationFrame(tick)
}

// ---------- maths ----------
const clamp01 = x => Math.max(0, Math.min(1, x))
const easeOutCubic = x => 1 - (1 - x) ** 3
const easeInOutCubic = x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2
const easeInCubic = x => x ** 3
// a damped spring from 0 to 1 with a soft overshoot (u = time / settle time)
const spring = u => u <= 0 ? 0 : 1 - Math.exp(-6 * u) * Math.cos(10 * u)
const lerp = (a, b, k) => a + (b - a) * k

// a soft round sprite, for sparkles and mist
let dotTex = null
function softDot() {
  if (dotTex) return dotTex
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  dotTex = new T.CanvasTexture(c); dotTex.colorSpace = T.SRGBColorSpace
  return dotTex
}
function shadowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  r.addColorStop(0, 'rgba(20,30,70,.55)'); r.addColorStop(1, 'rgba(20,30,70,0)')
  g.fillStyle = r; g.fillRect(0, 0, 128, 128)
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t
}

// a lumpy sphere: an icosphere pushed in and out by a few sine waves, so every puff looks hand-made
function puffGeometry(seed) {
  const g = new T.SphereGeometry(1, 72, 54), p = g.attributes.position, v = new T.Vector3()
  const a = 2 + (seed * 7.3 % 2), b = 3 + (seed * 3.1 % 2), ph = seed * 11.7
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const n = 1 + 0.045 * Math.sin(a * v.x + ph) * Math.sin(b * v.y + ph * .5) + 0.03 * Math.sin(5 * v.z + 2 * v.x + ph)
    v.multiplyScalar(n); p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals(); return g
}

// particles: a set of points with their own velocities, fading over a lifetime
function particles(n, { color, size, spread, speed, life, additive, origin }) {
  const geo = new T.BufferGeometry(), pos = new Float32Array(n * 3), vel = []
  for (let i = 0; i < n; i++) {
    const d = new T.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize()
    pos.set([origin.x + d.x * spread, origin.y + d.y * spread, origin.z + d.z * spread], i * 3)
    vel.push(d.multiplyScalar(speed * (0.35 + Math.random() * 0.65)))
  }
  geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  const mat = new T.PointsMaterial({ color, size, map: softDot(), transparent: true, depthWrite: false, sizeAttenuation: true,
    blending: additive ? T.AdditiveBlending : T.NormalBlending, opacity: 0 })
  const pts = new T.Points(geo, mat)
  pts.userData = { vel, life }
  return pts
}
function stepParticles(pts, age, dt, drag = 2.2, rise = 0) {
  const { vel, life } = pts.userData, p = pts.geometry.attributes.position
  if (age < 0) { pts.material.opacity = 0; return }
  const f = Math.exp(-drag * dt)
  for (let i = 0; i < vel.length; i++) {
    vel[i].multiplyScalar(f); vel[i].y += rise * dt
    p.setXYZ(i, p.getX(i) + vel[i].x * dt, p.getY(i) + vel[i].y * dt, p.getZ(i) + vel[i].z * dt)
  }
  p.needsUpdate = true
  const u = age / life
  pts.material.opacity = u < .12 ? u / .12 : Math.max(0, 1 - (u - .12) / .88) ** 1.5
}

// ================================================================================================
// POOF: the burst a big buddy vanishes in, at screen point (x, y), about sizePx across.
//   'cloud' : soft white puffs that billow out, brighten into vapour, plus sparkles and mist
//   'voxel' : the pixel critter shatters into tumbling 3D pixels that fall away, plus warm sparks
// ================================================================================================
export function poof(host, x, y, sizePx, style, accent) {
  cancel3d()
  const s = getStage(); fit()
  const { scene } = s
  const S = sizePx * unitsPerPx() / 4                 // 1 model unit = a quarter of the buddy
  const c = toWorld(x, y)
  scene.add(new T.HemisphereLight(0xeaf2ff, 0x7d8bc4, 1.5))
  const key = new T.DirectionalLight(0xfff1e0, 2.4); key.position.set(4, 6, 8); scene.add(key)
  const rim = new T.DirectionalLight(0x9cc2ff, 1.6); rim.position.set(-5, 3, -6); scene.add(rim)

  const bits = []
  const flat = style === 'confetti'                     // confetti: thin shiny paper squares in party colours
  if (style === 'voxel' || flat) {
    const cols = flat ? [0xffd166, 0x06d6a0, 0xef476f, 0x8ab4f8, 0xffffff, new T.Color(accent || '#8ab4f8').getHex()] : [0xf08a62, 0xf08a62, 0xc4603d, 0xffb08f, 0x2c2b33]
    const geo = new T.BoxGeometry(1, 1, 1)
    for (let i = 0; i < 90; i++) {
      // start on a grid filling the head, like the pixels it is made of
      const gx = (i % 10) - 4.5, gy = Math.floor(i / 10) - 4
      const m = new T.Mesh(geo, new T.MeshStandardMaterial({ color: cols[i % cols.length], roughness: flat ? .3 : .45, metalness: flat ? .35 : .05, transparent: true, side: T.DoubleSide }))
      const home = new T.Vector3(gx * .36 * S, -gy * .36 * S, (Math.random() - .5) * .3 * S)
      m.position.copy(c).add(home)
      const out = home.clone().normalize()
      m.userData = { v: new T.Vector3(out.x * (3 + Math.random() * 5), out.y * (3 + Math.random() * 5) + 3.5, (Math.random() - .3) * 6).multiplyScalar(S),
        r: new T.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 8 - 4), size: .34 * S * (0.7 + Math.random() * .5), delay: Math.hypot(gx, gy) * .012 }
      if (flat) m.userData.flat = true
      m.scale.setScalar(m.userData.size); if (flat) m.scale.z = m.userData.size * .08
      scene.add(m); bits.push(m)
    }
  } else {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + Math.random() * .3
      const m = new T.Mesh(puffGeometry(i + 3), new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: .85, sheen: 1, sheenColor: new T.Color(0xc4d8ff),
        emissive: new T.Color(0xc9d7ff), emissiveIntensity: .15, transparent: true }))
      const dir = new T.Vector3(Math.cos(a), Math.sin(a) * .8, (Math.random() - .5) * .6)
      m.position.copy(c); m.scale.setScalar(.001)
      m.userData = { dir, dist: (1.3 + Math.random() * 1.1) * S, r: (.55 + Math.random() * .45) * S, delay: Math.random() * .06 }
      scene.add(m); bits.push(m)
    }
  }
  const sparkA = particles(60, { color: new T.Color(accent || '#8ab4f8'), size: .5 * S, spread: .3 * S, speed: 10 * S, life: .9, additive: true, origin: c })
  const sparkW = particles(50, { color: 0xffffff, size: .32 * S, spread: .3 * S, speed: 8 * S, life: .8, additive: true, origin: c })
  const mist = particles(style === 'voxel' ? 0 : 36, { color: 0xeef3ff, size: 2 * S, spread: .8 * S, speed: 2 * S, life: 1.2, additive: false, origin: c })
  for (const p of [mist, sparkA, sparkW]) scene.add(p)

  let last = 0
  run(host, t => {
    const dt = Math.min(.05, t - last); last = t
    bits.forEach(m => {
      const d = m.userData, u = Math.max(0, t - d.delay)
      if (style === 'voxel' || flat) {
        d.v.y -= 16 * S * dt                                  // gravity
        m.position.addScaledVector(d.v, u > 0 ? dt : 0)
        m.rotation.x += d.r.x * dt; m.rotation.y += d.r.y * dt; m.rotation.z += d.r.z * dt
        const f = clamp01((u - .45) / .6)
        m.scale.setScalar(Math.max(.001, d.size * (1 - f * .7))); if (d.flat) m.scale.z *= .08
        m.material.opacity = 1 - f
      } else {
        const k = clamp01(u / .75), e = easeOutCubic(k)
        m.position.copy(c).addScaledVector(d.dir, e * d.dist)
        m.scale.setScalar(Math.max(.001, d.r * spring(u / .35) * (1 + e * .5)))
        m.rotation.z = e * 1.5
        m.material.emissiveIntensity = .15 + e * 1.1
        m.material.opacity = (1 - clamp01((k - .25) / .75)) ** 1.4
      }
    })
    stepParticles(sparkA, t - .02, dt, 2.6, -1.5 * S)
    stepParticles(sparkW, t - .05, dt, 2.8, -1 * S)
    stepParticles(mist, t, dt, 1.2, .6 * S)
    return t < 1.5
  })
}
