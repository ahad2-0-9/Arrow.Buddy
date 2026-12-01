// A hollow metal mask, built in code (no 3D file needed): the outline and eye holes are 2D paths,
// a depth function sculpts it (face wrap, centre ridge, brow arches, nose guard, jaw bars), and the
// shell gets real thickness (front + back + edge walls) so the eye holes and the gap between the bars
// are truly see-through. Units ≈ mm; x right, y up, z toward the viewer.
import * as T from './vendor/three.js'

// ---- the silhouette (SVG paths, y down) ----
const OUTLINE = 'M0,-96 C26,-82 54,-62 68,-34 C74,-18 74,4 66,24 C62,32 54,38 48,40 L48,96 L22,98 L20,44 C10,48 -10,48 -20,44 L-22,98 L-48,96 L-48,40 C-54,38 -62,32 -66,24 C-74,4 -74,-18 -68,-34 C-54,-62 -26,-82 0,-96 Z'
const EYE_L = 'M-8,-16 C-26,-22 -56,-22 -70,-14 C-68,4 -54,14 -36,14 C-20,14 -10,6 -8,-16 Z'
const EYE_R = 'M8,-16 C26,-22 56,-22 70,-14 C68,4 54,14 36,14 C20,14 10,6 8,-16 Z'

const smooth = (a, b, t) => { const u = Math.max(0, Math.min(1, (t - a) / (b - a))); return u * u * (3 - 2 * u) }
const g = (d, w) => Math.exp(-(d * d) / (w * w))

/** depth of the front surface at (x, ys) — ys is SVG-style (down = +) */
function depth(x, ys) {
  const ax = Math.abs(x), nx = x / 80
  let z = 30 * Math.pow(Math.max(0, 1 - nx * nx), 0.75)                 // wraps around the face
  z -= Math.pow(Math.min(ys, 30) / 112, 2) * 12                         // curves back at the top; the jaw bars hang straight
  z += 5 * g(x, 4.5) * smooth(-14, -40, ys)                             // centre ridge up the forehead
  // brow arches over each eye
  const browY = -24 - 12 * Math.sin(Math.PI * Math.max(0, Math.min(1, (ax - 6) / 62)))
  z += 5.5 * g(ys - browY, 4.5) * smooth(4, 10, ax) * smooth(72, 62, ax)
  // nose guard: a raised wedge down the middle, flaring at the tip
  const noseW = 5 + 5 * smooth(10, 34, ys)
  z += 10 * g(x, noseW) * smooth(-22, -8, ys) * smooth(42, 34, ys)
  // jaw bars: a little proud of the cheeks, rounded across
  if (ys > 34) {
    // each bar has a rounded (half-tube) front so it catches highlights like the real thing
    const across = Math.max(0, 1 - Math.pow((ax - 35) / 14, 2))
    z += (8 * Math.sqrt(across) - 3) * smooth(34, 48, ys) - 2.5 * smooth(70, 98, ys)
  }
  // cheekbones under the eyes
  z += 3 * g(ys - 22, 10) * g(ax - 42, 16)
  return z
}

export function buildMask() {
  const cv = document.createElement('canvas').getContext('2d')
  const outline = new Path2D(OUTLINE), eyeL = new Path2D(EYE_L), eyeR = new Path2D(EYE_R)
  const inside = (x, ys) => cv.isPointInPath(outline, x, ys) && !cv.isPointInPath(eyeL, x, ys) && !cv.isPointInPath(eyeR, x, ys)

  const STEP = 1.4, X0 = -76, X1 = 76, Y0 = -100, Y1 = 100
  const nx = Math.round((X1 - X0) / STEP) + 1, ny = Math.round((Y1 - Y0) / STEP) + 1
  const THICK = 3.2
  const pos = new Float32Array(nx * ny * 3 * 2)                         // front grid, then back grid
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = X0 + i * STEP, ys = Y0 + j * STEP, z = depth(x, ys), k = (j * nx + i) * 3
    pos[k] = x; pos[k + 1] = -ys; pos[k + 2] = z
    const kb = k + nx * ny * 3
    pos[kb] = x * 0.985; pos[kb + 1] = -ys; pos[kb + 2] = z - THICK
  }
  const on = new Uint8Array((nx - 1) * (ny - 1))
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++)
    on[j * (nx - 1) + i] = inside(X0 + (i + 0.5) * STEP, Y0 + (j + 0.5) * STEP) ? 1 : 0
  const cell = (i, j) => i >= 0 && j >= 0 && i < nx - 1 && j < ny - 1 && on[j * (nx - 1) + i]
  const F = (i, j) => j * nx + i, B = (i, j) => nx * ny + j * nx + i

  // smooth edges: a grid vertex of the mask that lies outside the true outline is slid onto it
  // (binary search toward the centre of a mask cell it belongs to) — no stair-steps on the rim or eye holes
  const place = (k, x, ys) => {
    const z = depth(x, ys), kb = k + nx * ny * 3
    pos[k] = x; pos[k + 1] = -ys; pos[k + 2] = z
    pos[kb] = x * 0.985; pos[kb + 1] = -ys; pos[kb + 2] = z - THICK
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = X0 + i * STEP, ys = Y0 + j * STEP
    if (inside(x, ys)) continue
    const owner = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]].find(([ci, cj]) => cell(ci, cj))
    if (!owner) continue
    let ox = x, oy = ys, ix = X0 + (owner[0] + 0.5) * STEP, iy = Y0 + (owner[1] + 0.5) * STEP
    for (let s = 0; s < 14; s++) {
      const mx = (ox + ix) / 2, my = (oy + iy) / 2
      if (inside(mx, my)) { ix = mx; iy = my } else { ox = mx; oy = my }
    }
    place((j * nx + i) * 3, (ox + ix) / 2, (oy + iy) / 2)
  }

  const front = [], back = [], walls = []
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (!cell(i, j)) continue
    const a = F(i, j), b = F(i + 1, j), c = F(i + 1, j + 1), d = F(i, j + 1)
    front.push(a, d, b, b, d, c)                                         // faces +z
    const A = B(i, j), Bb = B(i + 1, j), C = B(i + 1, j + 1), D = B(i, j + 1)
    back.push(A, Bb, D, Bb, C, D)                                        // faces −z
    // edge walls where the neighbour cell is empty (outline, eye holes, bar gap)
    if (!cell(i, j - 1)) walls.push(a, b, Bb, a, Bb, A)
    if (!cell(i + 1, j)) walls.push(b, c, C, b, C, Bb)
    if (!cell(i, j + 1)) walls.push(c, d, D, c, D, C)
    if (!cell(i - 1, j)) walls.push(d, a, A, d, A, D)
  }
  const make = idx => {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(pos, 3))
    geo.setIndex(idx); geo.computeVertexNormals(); return geo
  }
  // spikes on the temples, pointing outward
  const spike = s => {
    const geo = new T.ConeGeometry(4.2, 34, 18); geo.rotateZ(-s * Math.PI / 2)
    geo.translate(s * 82, 16, depth(s * 66, -16) - 6); return geo
  }
  return { front: make(front), back: make(back), walls: make(walls), spikes: [spike(-1), spike(1)] }
}

/** a soft studio "sky" for chrome reflections: bright top, dark horizon band, bright floor + two softboxes */
export function chromeEnvironment(renderer) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256
  const x = c.getContext('2d')
  const gr = x.createLinearGradient(0, 0, 0, 256)
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.38, '#b9c1cb'); gr.addColorStop(0.49, '#262a31')
  gr.addColorStop(0.54, '#0f1115'); gr.addColorStop(0.62, '#7b838d'); gr.addColorStop(1, '#e4e8ec')
  x.fillStyle = gr; x.fillRect(0, 0, 512, 256)
  for (const [cx, cy, r] of [[150, 60, 46], [380, 80, 34]]) {
    const rg = x.createRadialGradient(cx, cy, 0, cx, cy, r); rg.addColorStop(0, '#ffffff'); rg.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = rg; x.fillRect(cx - r, cy - r, r * 2, r * 2)
  }
  const tex = new T.CanvasTexture(c); tex.mapping = T.EquirectangularReflectionMapping; tex.colorSpace = T.SRGBColorSpace
  const pm = new T.PMREMGenerator(renderer), env = pm.fromEquirectangular(tex).texture
  tex.dispose(); pm.dispose()
  return env
}
