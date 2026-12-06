// 3D model heads (three.js): real meshes from 3D files, with the same controls as the other heads
// (setState / setLookAt / poke / destroy). The face (eyes, mouth) is a drawn decal wrapped on the head,
// redrawn for each mood and blink, so it turns with the model in 3D.
import * as T from './vendor/three.js'
import { buildMask, chromeEnvironment } from './mask3d.js'

// ---------- models ----------
// parts are in the file's own millimetres, Z up; `face` places the decal; `frame` fits the camera.
export const MODELS = {
  // a hollow chrome mask, built in code (mask3d.js) — no head, no eyes: you see straight through the holes
  doom3d: {
    top: 0.45, build: 'mask', yUp: true, face: null,
    frame: { center: 0, height: 228 },
  },
  // Claude pixel critter, built in code from blocks: body, arm nubs, four legs, block eyes that react to moods.
  // Rests turned a little to the side and seen from slightly above, so its depth reads.
  claude3d: {
    top: 0.42, build: 'voxel', yUp: true, face: null, baseRy: -0.42, baseRx: 0.16,
    frame: { center: -6, height: 212 },
  },
  batman3d: {
    top: 0.44,
    parts: [
      { file: 'models/head.bin', color: '#e2a576', rough: 0.5, offset: [0, 0, 0] },
      // fluffy cowl: plush fur shells (length mm, layers, strand density per mm, root/tip colours)
      { file: 'models/cowl.bin', color: '#1d1d24', rough: 0.9, offset: [0, 0, 0],
        fur: { length: 2.6, layers: 16, density: 1.35, root: '#0e0e13', tip: '#4a4a5c' } },
    ],
    // decal: a cylinder segment around the head front; features placed in millimetres (x across, z up)
    face: { radius: 25.7, z: 30, height: 34, arc: 150, facing: 0, eyeX: 9.5, eyeZ: 37, eyeW: 7.6, eyeH: 3.7, mouthZ: 19, mouthW: 8 },
    frame: { center: 46, height: 104 },                                 // camera aim (mm up) and visible height
    eyes: 'slits', mouth: 'frown',
  },
}

// ---------- mesh loading (shared by every instance) ----------
const cache = new Map()
function loadBin(url) {
  if (!cache.has(url)) cache.set(url, new Promise((res, rej) => {
    const x = new XMLHttpRequest()                     // XHR works for file:// pages in Electron, fetch doesn't
    x.open('GET', url); x.responseType = 'arraybuffer'
    x.onload = () => {
      const b = x.response, [nv, ni] = new Uint32Array(b, 0, 2)
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(b, 8, nv * 3), 3))
      g.setIndex(new T.BufferAttribute(new Uint32Array(b, 8 + nv * 12, ni), 1))
      g.computeVertexNormals()
      res(g)
    }
    x.onerror = () => rej(new Error('could not load ' + url))
    x.send()
  }))
  return cache.get(url)
}

// ---------- the face decal ----------
const MOODS = {
  idle: ['open', 'rest'], happy: ['happy', 'smile'], excited: ['wide', 'grin'], proud: ['happy', 'smile'],
  laughing: ['happy', 'grin'], playful: ['happy', 'smile'], humming: ['happy', 'o'], curious: ['open', 'flat'],
  suspicious: ['narrow', 'flat'], angry: ['narrow', 'frown'], surprised: ['wide', 'o'], scared: ['wide', 'o'],
  dragging: ['wide', 'o'], waking: ['wide', 'o'], confused: ['open', 'flat'], sad: ['open', 'frown'],
  shy: ['happy', 'smile'], drowsy: ['narrow', 'flat'], sleeping: ['closed', 'flat'],
}
function drawFace(cx, w, h, model, eye, mouth) {
  cx.clearRect(0, 0, w, h)
  const F = model.face, ppm = w / (F.radius * F.arc * Math.PI / 180)   // canvas px per millimetre
  const zTop = F.z + F.height / 2, mid = w / 2
  const s = ppm * F.eyeW / 20                                         // eye drawing unit (an eye is ~20 units wide)
  cx.lineCap = 'round'; cx.lineJoin = 'round'
  // eyes: white slits with dark outline (angled like the cowl)
  for (const side of [-1, 1]) {
    const ex = mid + side * F.eyeX * ppm, ey = (zTop - F.eyeZ) * ppm
    cx.save(); cx.translate(ex, ey); cx.scale(side, 1)
    cx.beginPath()
    if (eye === 'closed') { cx.moveTo(-9 * s, 0); cx.lineTo(9 * s, 2 * s); cx.lineWidth = 3 * s; cx.strokeStyle = '#f4f4f4'; cx.stroke(); cx.restore(); continue }
    const hgt = { open: 1, wide: 1.45, narrow: 0.55, happy: 0.85 }[eye] * F.eyeH * ppm
    if (eye === 'happy') { cx.moveTo(-10 * s, 2 * s); cx.quadraticCurveTo(0, -hgt * 1.6, 10 * s, 2 * s); cx.quadraticCurveTo(0, -hgt * 0.4, -10 * s, 2 * s) }
    else { cx.moveTo(-11 * s, -hgt * 0.4); cx.lineTo(9 * s, -hgt); cx.lineTo(8 * s, hgt * 0.7); cx.lineTo(-10 * s, hgt * 0.5); cx.closePath() }
    cx.fillStyle = '#f6f6f6'; cx.fill(); cx.lineWidth = 2.2 * s; cx.strokeStyle = '#0d0d10'; cx.stroke()
    cx.restore()
  }
  // mouth
  const m = mouth === 'rest' ? model.mouth : mouth, my = (zTop - F.mouthZ) * ppm
  {
    const k = F.mouthW / 24                                           // mouth shapes below are 24 units wide
    cx.save(); cx.translate(mid, my); cx.scale(k * ppm, k * ppm); cx.translate(-mid, -my)
  }

  cx.strokeStyle = '#2a1712'; cx.fillStyle = '#5a1f1a'; cx.lineWidth = 2.4
  cx.beginPath()
  if (m === 'frown') { cx.moveTo(mid - 12, my + 3); cx.quadraticCurveTo(mid, my - 4, mid + 12, my + 3); cx.stroke() }
  else if (m === 'smile') { cx.moveTo(mid - 12, my - 2); cx.quadraticCurveTo(mid, my + 7, mid + 12, my - 2); cx.stroke() }
  else if (m === 'grin') { cx.moveTo(mid - 14, my - 3); cx.quadraticCurveTo(mid, my + 12, mid + 14, my - 3); cx.closePath(); cx.fill(); cx.stroke() }
  else if (m === 'o') { cx.ellipse(mid, my, 5, 6, 0, 0, Math.PI * 2); cx.fill(); cx.stroke() }
  else { cx.moveTo(mid - 10, my); cx.lineTo(mid + 10, my); cx.stroke() }
  cx.restore()
}

// ---------- fur (shell texturing) ----------
// The mesh is drawn again in N thin shells pushed out along its normals; each shell keeps only the pixels
// that belong to a strand (hashed from the surface position), and strands thin out toward their tips.
// Tips droop a little and trail behind motion (uSway), so the fur looks soft and moves.
function furMaterial(fur, layer, sway) {
  return new T.ShaderMaterial({
    uniforms: {
      uLayer: { value: layer }, uLen: { value: fur.length }, uDensity: { value: fur.density }, uSway: sway,
      uRoot: { value: new T.Color(fur.root) }, uTip: { value: new T.Color(fur.tip) },
    },
    vertexShader: `
      uniform float uLayer, uLen; uniform vec3 uSway;
      varying vec3 vObj; varying vec3 vN; varying float vL;
      void main() {
        vObj = position; vL = uLayer;
        vec3 p = position + normal * uLen * uLayer;
        p += uSway * uLayer * uLayer;                       // tips trail behind motion
        p.z -= 0.35 * uLen * uLayer * uLayer;               // a little droop (file Z is up)
        vN = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uLayer, uDensity; uniform vec3 uRoot, uTip;
      varying vec3 vObj; varying vec3 vN; varying float vL;
      float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        // tilted grid (no straight rows on flat areas) + each strand jittered inside its cell
        const mat3 R = mat3(0.82, 0.41, -0.40, -0.48, 0.87, -0.09, 0.31, 0.27, 0.91);
        vec3 q = R * vObj * uDensity, cell = floor(q);
        float h = hash(cell);
        vec3 jit = vec3(hash(cell + 7.1), hash(cell + 3.3), hash(cell + 5.7)) - 0.5;
        vec3 f = fract(q) - 0.5 - jit * 0.45;
        float r = length(f);
        if (h < vL * 0.85 || r > mix(0.62, 0.16, vL)) discard;   // fewer, thinner strands toward the tips
        vec3 n = normalize(vN);
        float light = 0.38 + 0.75 * max(dot(n, normalize(vec3(-0.3, 0.55, 0.78))), 0.0);
        vec3 col = mix(uRoot, uTip, pow(vL, 0.8)) * light;
        col += pow(1.0 - abs(n.z), 2.5) * 0.35 * vL * vec3(0.62, 0.7, 1.0);      // soft rim glow on the fluff
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  })
}

// ---------- the controller ----------
export function createModelHead(target, { kind = 'batman3d', size = 120, state = 'idle' } = {}) {
  const host = typeof target === 'string' ? document.querySelector(target) : target
  const M = MODELS[kind] || MODELS.batman3d
  const wrap = document.createElement('span')
  wrap.className = 'bs-avatar model-head'
  wrap.style.cssText = `display:block;width:${size}px;height:${size}px;transform-origin:50% 55%`
  host.append(wrap)

  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(dpr); renderer.setSize(size, size); renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.domElement.style.cssText = `width:${size}px;height:${size}px;display:block`
  wrap.append(renderer.domElement)

  const scene = new T.Scene()
  scene.add(new T.HemisphereLight(0xffffff, 0x3a3440, 1.5))
  const key = new T.DirectionalLight(0xffffff, 2.4); key.position.set(-40, 80, 120); scene.add(key)
  const rim = new T.DirectionalLight(0x9fb4ff, 1.4); rim.position.set(90, 40, -80); scene.add(rim)
  const camera = new T.PerspectiveCamera(22, 1, 10, 2000)
  const dist = (M.frame.height / 2) / Math.tan((22 / 2) * Math.PI / 180)
  camera.position.set(0, 0, dist); camera.lookAt(0, 0, 0)

  // pivot (turns with gaze) → model (Z-up file coordinates turned to Y-up, centred on the frame)
  const pivot = new T.Group(); scene.add(pivot)
  const model = new T.Group(); model.rotation.x = M.yUp ? 0 : -Math.PI / 2; model.position.y = -M.frame.center; pivot.add(model)

  // face decal on a curved strip around the head front (models without a face skip this)
  let fc = null, fctx = null, tex = null, strip = null
  if (M.face) {
    fc = document.createElement('canvas'); fc.width = 512; fc.height = 512 * (M.face.height / (M.face.radius * M.face.arc * Math.PI / 180))
    fctx = fc.getContext('2d'); tex = new T.CanvasTexture(fc); tex.colorSpace = T.SRGBColorSpace
    const arc = M.face.arc * Math.PI / 180
    strip = new T.Mesh(new T.CylinderGeometry(M.face.radius, M.face.radius, M.face.height, 48, 1, true, (M.face.facing * Math.PI / 180) - arc / 2, arc),
      new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: T.DoubleSide }))
    strip.rotation.x = Math.PI / 2; strip.position.z = M.face.z; model.add(strip)
  }

  let disposed = false, ready = false, voxEyes = null, voxMouth = null, lastVox = ''
  const sway = { value: new T.Vector3() }, swayV = new T.Vector3(), mats = []
  const geos = []
  if (M.build === 'mask') {
    // polished chrome outside, darker brushed metal inside; reflections from a soft studio sky
    scene.environment = chromeEnvironment(renderer)
    const chrome = new T.MeshStandardMaterial({ color: '#eef1f4', metalness: 1, roughness: 0.14, envMapIntensity: 1.25 })
    const inner = new T.MeshStandardMaterial({ color: '#4a5058', metalness: 0.85, roughness: 0.42, side: T.DoubleSide })
    mats.push(chrome, inner)
    const m = buildMask(); geos.push(m.front, m.back, m.walls, ...m.spikes)
    model.add(new T.Mesh(m.front, chrome), new T.Mesh(m.back, inner), new T.Mesh(m.walls, chrome))
    for (const sp of m.spikes) model.add(new T.Mesh(sp, chrome))
    ready = true
  } else if (M.build === 'voxel') {
    const skin = new T.MeshStandardMaterial({ color: '#f08a62', roughness: 0.55, metalness: 0.02 })
    const shade = new T.MeshStandardMaterial({ color: '#d9744f', roughness: 0.6, metalness: 0.02 })
    const ink = new T.MeshStandardMaterial({ color: '#141414', roughness: 0.25, metalness: 0.1 })
    mats.push(skin, shade, ink)
    const box = (w, h, d, mat, x, y, z) => { const g = new T.BoxGeometry(w, h, d); geos.push(g); const m = new T.Mesh(g, mat); m.position.set(x, y, z); model.add(m); return m }
    box(124, 84, 64, skin, 0, 4, 0)                                         // body
    for (const sx of [-1, 1]) box(26, 22, 34, skin, sx * 75, -2, 0)         // arm nubs
    for (const x of [-44, -20, 20, 44]) box(12, 28, 16, shade, x, -50, 0)   // legs
    voxEyes = [-26, 26].map(x => box(12, 22, 6, ink, x, 10, 33))
    voxMouth = box(18, 7, 6, ink, 0, -12, 33); voxMouth.visible = false
    ready = true
  } else Promise.all(M.parts.map(p => loadBin(p.file))).then(geos => {
    if (disposed) return
    geos.forEach((g, i) => {
      const p = M.parts[i]
      const base = new T.MeshStandardMaterial({ color: new T.Color(p.color), roughness: p.rough, metalness: 0.05 }); mats.push(base)
      const mesh = new T.Mesh(g, base)
      mesh.position.set(...p.offset); if (p.rotZ) mesh.rotation.z = p.rotZ
      model.add(mesh)
      if (p.fur) for (let k = 1; k <= p.fur.layers; k++) {
        const m = furMaterial(p.fur, k / p.fur.layers, sway); mats.push(m)
        const shell = new T.Mesh(g, m); shell.position.copy(mesh.position); shell.rotation.copy(mesh.rotation)
        model.add(shell)
      }
    })
    ready = true; dirty = true
  }).catch(e => console.error(e.message))
  // fur follows motion: head turns (from inside) + cursor movement (from the overlay via setMotion)
  let prevRy = 0, prevRx = 0, motion = [0, 0]

  let mood = MOODS[state] ? state : 'idle', lastFace = '', dirty = true
  const pose = [0, 0, 0]
  let look = [0, 0], tgt = [0, 0], blinkUntil = 0, nextBlink = performance.now() + 2000
  const gestures = []
  let raf = 0
  function frame(now) {
    if (disposed) return
    if (now > nextBlink) { blinkUntil = now + 130; nextBlink = now + 2300 + Math.random() * 3200 }
    let [eye, mouth] = MOODS[mood] || MOODS.idle
    if (now < blinkUntil && eye !== 'closed') eye = 'closed'
    const fk = eye + mouth
    if (voxEyes && fk !== lastVox) {
      // block eyes: open, closed (a thin bar), happy (short and raised), narrow, wide
      const [sx, sy, dy] = { closed: [1.3, .22, -4], happy: [1.3, .3, 4], narrow: [1.2, .45, -2], wide: [1.3, 1.25, 1] }[eye] || [1, 1, 0]
      voxEyes.forEach(m => { m.scale.set(sx, sy, 1); m.position.y = 10 + dy })
      voxMouth.visible = ['o', 'grin', 'smile'].includes(mouth); voxMouth.scale.set(mouth === 'o' ? .55 : 1, mouth === 'o' ? 1.6 : 1, 1)
      lastVox = fk; dirty = true
    }
    if (M.face && fk !== lastFace) { drawFace(fctx, fc.width, fc.height, M, eye, mouth); tex.needsUpdate = true; lastFace = fk; dirty = true }

    const dl = Math.abs(tgt[0] - look[0]) + Math.abs(tgt[1] - look[1])
    look[0] += (tgt[0] - look[0]) * 0.12; look[1] += (tgt[1] - look[1]) * 0.12
    let ry = look[0] * 0.75 + (M.baseRy || 0), rx = -look[1] * 0.35 + (M.baseRx || 0), ty = 0, sy = 1, rz = 0
    if (!M.face) {
      // no face to animate: moods show as body language (tilt, droop, perk up, bob)
      const P = { angry: [0.2, 0, 0], suspicious: [0.08, 0, 0.14], sad: [0.26, 0, -0.1], confused: [0.05, 0, 0.18],
        surprised: [-0.16, 0, 0], scared: [-0.12, 0, 0], waking: [-0.12, 0, 0], drowsy: [0.22, 0, 0.06], sleeping: [0.32, 0, 0.08],
        proud: [-0.12, 0, 0], shy: [0.18, 0, -0.16] }[mood] || [0, 0, 0]
      pose[0] += (P[0] - pose[0]) * 0.1; pose[2] += (P[2] - pose[2]) * 0.1
      rx += pose[0]; rz += pose[2]
      if (mood === 'happy' || mood === 'laughing' || mood === 'excited' || mood === 'playful' || mood === 'humming') { ty += Math.abs(Math.sin(now / 140)) * 6; rz += Math.sin(now / 280) * 0.08; dirty = true }
      if (mood === 'sleeping') { rz += Math.sin(now / 900) * 0.05; dirty = true }
      if (Math.abs(P[0] - pose[0]) + Math.abs(P[2] - pose[2]) > 0.002) dirty = true
    }
    for (let i = gestures.length - 1; i >= 0; i--) {
      const g = gestures[i], u = (now - g.t0) / g.dur
      if (u >= 1) { gestures.splice(i, 1); continue }
      if (g.kind === 'nod') rx += Math.sin(u * Math.PI * 2 * g.turns) * 0.35 * (1 - u)
      if (g.kind === 'bounce') { const b = Math.sin(u * Math.PI); ty += b * 10; sy = 1 + b * 0.05 }
      if (g.kind === 'spin') ry += u * Math.PI * 2 * g.turns
    }
    pivot.rotation.set(rx, ry, rz); pivot.position.y = ty; pivot.scale.set(1, sy, 1)
    // fur sway: a damped spring pushed opposite to the motion (file space: x across, z up)
    const pushX = -(ry - prevRy) * 70 - motion[0] * 0.0016, pushZ = (rx - prevRx) * 40 + motion[1] * 0.0012
    prevRy = ry; prevRx = rx
    swayV.x += (pushX - sway.value.x) * 0.08 - swayV.x * 0.18
    swayV.z += (pushZ - sway.value.z) * 0.08 - swayV.z * 0.18
    sway.value.x = Math.max(-2.5, Math.min(2.5, sway.value.x + swayV.x))
    sway.value.z = Math.max(-2.5, Math.min(2.5, sway.value.z + swayV.z))
    const moving = Math.abs(swayV.x) + Math.abs(swayV.z) + Math.abs(sway.value.x) + Math.abs(sway.value.z) > 0.01
    if (ready && (dirty || dl > 0.002 || gestures.length || moving)) { renderer.render(scene, camera); dirty = false }
    raf = requestAnimationFrame(frame)
  }
  raf = requestAnimationFrame(frame)

  return {
    setState(s) { if (!MOODS[s]) return false; mood = s; return true },
    setLookAt(p) { tgt = p ? [Math.max(-1, Math.min(1, p[0])), Math.max(-1, Math.min(1, p[1]))] : [0, 0] },
    poke(kind, turns = 1) { gestures.push({ kind, t0: performance.now(), dur: kind === 'spin' ? 700 * turns : kind === 'nod' ? 420 * turns : 420, turns }) },
    /** cursor velocity in px/s (the overlay calls this) — makes the fur blow back as you move */
    setMotion(vx, vy) { motion = [vx, vy] },
    setFace() {}, setEmphasis() {}, setMuted() {}, setSettleAfterMs() {}, pause() {}, resume() {},
    getState: () => ({ state: mood, clip: null, paused: false }),
    destroy() {
      disposed = true; cancelAnimationFrame(raf)
      mats.forEach(m => m.dispose())
      geos.forEach(g => g.dispose?.()); scene.environment?.dispose?.()
      renderer.dispose(); tex?.dispose(); strip?.geometry.dispose(); renderer.forceContextLoss?.(); wrap.remove()
    },
    // for tuning in a test page
    _debug: { model, strip, pivot, render: () => { dirty = true } },
  }
}
