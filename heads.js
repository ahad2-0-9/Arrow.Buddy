// Head builder: a small, editable "spec" → a Bible Strong engine character.
// Coordinates are the engine's: head sphere ≈ 240 wide, y up is negative, z toward the viewer is positive.
// The engine allows 16 extra parts, so low-priority parts (earrings, extra hair) drop first when needed.

export const OPTIONS = {
  shape:   [['round', 'Round'], ['cloud', 'Fluffy cloud'], ['bean', 'Bean'], ['boxy', 'Boxy'], ['pixel', 'Pixel critter']],
  mouth:   [['smile', 'Smile'], ['grin', 'Big grin'], ['toothy', 'Toothy grin'], ['flat', 'Flat'], ['frown', 'Frown'], ['open', 'Open "o"'], ['none', 'None']],
  pattern: [['none', 'None'], ['web', 'Spider web']],
  maskEyes: [['none', 'Normal eyes'], ['spider', 'Spider lenses'], ['bat', 'Bat slits']],
  prop:    [['none', 'None'], ['laptop', 'Laptop']],
  personality: [['buddy', 'Easygoing'], ['joker', 'Joker (cackles, cards)'], ['batman', 'Dark knight (broods, vanishes, bats)'], ['spider', 'Spider (web, upside-down, spider-sense)'], ['claude', 'Thinker (✻, codes)'], ['cloud', 'Cloud (floats, rain, rainbows)'], ['rocker', 'Rocker (✌, head-bangs)'], ['doom', 'Masked villain (beat-nods, mic, metal clanks)']],
  brows:   [['none', 'None'], ['soft', 'Soft'], ['straight', 'Straight'], ['thick', 'Thick'], ['angry', 'Angry'], ['worried', 'Worried']],
  hair:    [['none', 'None'], ['short', 'Short'], ['afro', 'Afro'], ['buns', 'Space buns'], ['spiky', 'Spiky'], ['long', 'Long'], ['slick', 'Slicked back']],
  hat:     [['none', 'None'], ['cap', 'Cap'], ['backcap', 'Backwards cap'], ['beanie', 'Beanie'], ['bucket', 'Bucket hat'], ['bandana', 'Bandana'], ['cowl', 'Bat cowl'], ['batears', 'Bat ears'], ['tophat', 'Top hat'], ['crown', 'Crown']],
  glasses: [['none', 'None'], ['rims', 'Nerd rims'], ['round', 'Round shades'], ['square', 'Square shades'], ['y2k', 'Y2K shield'], ['gothic', 'Gothic chrome ✝']],
}

export const DEFAULT_SPEC = {
  shape: 'round', skin: '#c68a5b', outline: '#141312', outlineWidth: 5,
  eyeColor: '#16110e', eyeSize: 1, eyeHeight: 1, eyeGap: 1, eyeY: 0.04,
  mouth: 'smile', nose: true, ears: true, earrings: false, scar: false,
  pattern: 'none', patternColor: '#111111', eyeRims: false, maskEyes: 'none', prop: 'none', personality: 'buddy',
  brows: 'soft', browColor: '#1b1513',
  hair: 'short', hairColor: '#221a16',
  hat: 'none', hatColor: '#6cb6f2', hatAccent: '#8ee07f',
  glasses: 'none', lensColor: '#1a1a22', frameColor: '#d7dde5',
}

export const PRESETS = [
  {
    id: 'cloud', name: 'Fluffy Cloud', preset: true,
    spec: { ...DEFAULT_SPEC, personality: 'cloud', shape: 'cloud', skin: '#f5f8ff', outline: '#5d6b8a', outlineWidth: 5,
      eyeColor: '#2b3550', eyeSize: 0.95, eyeHeight: 1.05, eyeY: 0.1, mouth: 'smile', nose: false, ears: false,
      brows: 'none', hair: 'none' },
  },
  {
    id: 'my-head', name: 'My Head', preset: false,
    spec: { ...DEFAULT_SPEC, skin: '#8d5a36', outline: '#141312', eyeSize: 0.85, eyeHeight: 0.8, eyeGap: 1.05, eyeY: 0.04,
      mouth: 'smile', nose: true, ears: true, earrings: true, brows: 'none', hair: 'afro', hairColor: '#171515',
      glasses: 'rims', frameColor: '#141312' },
  },
  // hand-drawn heads (see drawn.js): detailed SVG art instead of 3D parts
  { id: 'flag-bandana', name: 'Flag Bandana', preset: true, drawn: 'bandana', top: 0.52, spec: { personality: 'rocker' } },
  { id: 'joker', name: 'Joker', preset: true, drawn: 'joker', top: 0.5, spec: { personality: 'joker' } },
  { id: 'batman', name: 'Batman', preset: true, drawn: 'batman', top: 0.5, spec: { personality: 'batman' } },
  { id: 'spider', name: 'Spider-Man', preset: true, drawn: 'spider', top: 0.42, spec: { personality: 'spider' } },
  // real 3D model head (see model.js), from the user's Batman 2006 STL files
  { id: 'batman3d', name: 'Batman 3D', preset: true, model: 'batman3d', top: 0.44, scale: 1.4, spec: { personality: 'batman' } },
  // hollow chrome mask, built in code (mask3d.js) — just the mask, no head
  { id: 'metal-mask', name: 'Metal Mask', preset: true, model: 'doom3d', top: 0.45, scale: 1.3, spec: { personality: 'doom' } },
  {
    id: 'claude', name: 'Claude Buddy', preset: true,
    spec: { ...DEFAULT_SPEC, personality: 'claude', shape: 'pixel', skin: '#f08a62', outline: '#c4603d', outlineWidth: 0,
      eyeColor: '#0d0d0d', eyeSize: 0.62, eyeHeight: 1.55, eyeGap: 1.3, eyeY: -0.02,
      mouth: 'none', nose: false, ears: false, brows: 'none', hair: 'none', hat: 'none', glasses: 'none',
      prop: 'laptop' },
  },
]

const S = (type, width, height, depth, extra = {}) => ({ type, width, height, depth, roundness: 1, ...extra })
const hex = (c, fb) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c.toLowerCase() : fb)
const clamp = (v, a, b) => Math.max(a, Math.min(b, Number.isFinite(+v) ? +v : a))

/** spec → { character, top }  (top = pivot height above the head centre, in head-box units) */
export function buildHead(input, name = 'Head') {
  const sp = { ...DEFAULT_SPEC, ...input }
  const skin = hex(sp.skin, DEFAULT_SPEC.skin)
  const hairC = hex(sp.hairColor, '#221a16'), hatC = hex(sp.hatColor, '#6cb6f2'), hatA = hex(sp.hatAccent, '#8ee07f')
  const lens = hex(sp.lensColor, '#1a1a22'), frame = hex(sp.frameColor, '#d7dde5'), browC = hex(sp.browColor, '#1b1513')
  const eyeY = clamp(sp.eyeY, -0.3, 0.4)
  const ey = eyeY * 118                       // eye height in engine units (down = +)
  const gap = clamp(sp.eyeGap, 0.5, 1.8)
  const parts = []                            // { pri, node }  higher pri = kept first
  const add = (pri, color, surface, position, rotation = [0, 0, 0]) =>
    parts.push({ pri, node: { color, followsHead: true, surface, position, rotation } })
  let top = 0.56
  const hasHat = sp.hat !== 'none'

  // ---- head shape ----
  let primary = S('sphere', 240, 236, 232)
  if (sp.shape === 'bean') primary = S('capsule', 214, 262, 214)
  if (sp.shape === 'boxy') primary = S('cube', 232, 224, 220, { roundness: 0.55 })
  if (sp.shape === 'block') primary = S('cylinder', 236, 232, 236, { roundness: 0.35, topScale: 1, bottomScale: 1 })
  if (sp.shape === 'pixel') {
    // a flat-sided, wide block with little arm nubs (pixel-mascot style)
    primary = S('cube', 260, 196, 170, { roundness: 0 })
    add(88, skin, S('cube', 62, 52, 70, { roundness: 0 }), [-156, 22, 0])
    add(88, skin, S('cube', 62, 52, 70, { roundness: 0 }), [156, 22, 0])
    top = Math.max(top, 0.46)
  }
  if (sp.shape === 'cloud') {
    primary = S('sphere', 232, 220, 228)
    const puffs = [[-112, -18, 128], [112, -18, 128], [-64, -88, 136], [64, -88, 136], [0, -112, 120], [-96, 62, 96], [96, 62, 96]]
    puffs.forEach(([x, y, d], i) => add(90 - i, skin, S('sphere', d, d * 0.92, d * 0.9), [x, y, -26]))
    top = Math.max(top, 0.7)
  }

  // ---- ears & earrings ----
  if (sp.ears && sp.shape !== 'cloud') {
    add(70, skin, S('sphere', 46, 58, 36), [-118, 12, -2]); add(70, skin, S('sphere', 46, 58, 36), [118, 12, -2])
    if (sp.earrings) { add(20, '#dfe4ea', S('sphere', 18, 18, 18), [-122, 44, 4]); add(20, '#dfe4ea', S('sphere', 18, 18, 18), [122, 44, 4]) }
  }

  // ---- hair ----
  const hair = sp.hair
  if (hair === 'afro') {
    if (!hasHat) {
      add(60, hairC, S('sphere', 280, 180, 250), [0, -80, -15])
      add(40, hairC, S('sphere', 132, 120, 130), [-62, -146, -20]); add(40, hairC, S('sphere', 132, 120, 130), [62, -146, -20])
      top = Math.max(top, 0.78)
    }
    add(55, hairC, S('sphere', 112, 112, 112), [-116, -42, -25]); add(55, hairC, S('sphere', 112, 112, 112), [116, -42, -25])
  } else if (hair === 'long') {
    // long hair (shows under hats too): one big sheet behind the head, falling past the chin on both sides
    add(58, hairC, S('sphere', 300, 232, 150), [0, 6, -72])
    if (!hasHat) { add(55, hairC, S('sphere', 252, 150, 246), [0, -66, -16]); top = Math.max(top, 0.62) }
  } else if (hair === 'slick' && !hasHat) {
    // swept-back pompadour: a tall crown and a front wave
    add(60, hairC, S('sphere', 266, 162, 258), [0, -100, -30])
    add(59, hairC, S('sphere', 220, 100, 150), [0, -128, 30], [-12, 0, 0])
    top = Math.max(top, 0.82)
  } else if (hair !== 'none' && !hasHat) {
    add(60, hairC, S('sphere', 252, 150, 246), [0, -66, -16])
    top = Math.max(top, 0.6)
    if (hair === 'buns') {
      add(45, hairC, S('sphere', 84, 84, 84), [-84, -128, -12]); add(45, hairC, S('sphere', 84, 84, 84), [84, -128, -12])
      top = Math.max(top, 0.72)
    }
    if (hair === 'spiky') {
      ;[[-70, -118, -34], [-24, -136, 0], [24, -136, 0], [70, -118, -34]].forEach(([x, y, r], i) =>
        add(44 - i, hairC, S('cone', 54, 74, 54, { roundness: 0.4 }), [x, y, -16], [0, 0, r]))
      top = Math.max(top, 0.76)
    }
  }

  // ---- hats ----
  if (sp.hat === 'cap' || sp.hat === 'backcap') {
    add(80, hatC, S('sphere', 254, 160, 248), [0, -78, -6])
    if (sp.hat === 'cap') add(79, hatA, S('cube', 252, 30, 150, { roundness: 1 }), [0, -74, 100], [-16, 0, 0])
    else add(79, hatA, S('cube', 200, 26, 120, { roundness: 1 }), [0, -70, -112], [16, 0, 0])
    top = Math.max(top, 0.68)
  } else if (sp.hat === 'beanie') {
    add(80, hatC, S('sphere', 258, 196, 250), [0, -84, -4])
    add(79, hatA, S('cube', 262, 42, 252, { roundness: 1 }), [0, -40, -2])
    add(78, hatA, S('sphere', 58, 58, 58), [0, -186, -10])
    top = Math.max(top, 0.88)
  } else if (sp.hat === 'bucket') {
    add(80, hatC, S('cylinder', 222, 104, 222, { topScale: 0.86 }), [0, -118, -4])
    add(79, hatA, S('cylinder', 330, 18, 330, { topScale: 1 }), [0, -70, 2], [-6, 0, 0])
    top = Math.max(top, 0.8)
  } else if (sp.hat === 'bandana') {
    // a do-rag: snug crown in the main colour, a rounded knot at the back in the accent colour
    add(80, hatC, S('sphere', 262, 172, 252), [0, -84, -8])
    add(78, hatA, S('sphere', 70, 60, 60), [62, -150, -86])
    top = Math.max(top, 0.8)
  } else if (sp.hat === 'cowl') {
    // bat cowl: covers the head down past the eyes (the white eyes show on it), two pointed ears
    // a sleeve over the whole upper head (LEGO-friendly), pointed ears, white mask eyes on top of it
    const block = sp.shape === 'block' || sp.shape === 'boxy' || sp.shape === 'pixel'
    add(80, hatC, block ? S('cylinder', 252, 160, 252, { roundness: 0.35, topScale: 1, bottomScale: 1 }) : S('sphere', 258, 210, 252), block ? [0, -48, 0] : [0, -28, -4])
    add(79, hatC, S('cone', 50, 84, 44, { roundness: 0.2 }), [-74, -150, -6], [0, 0, -8])
    add(79, hatC, S('cone', 50, 84, 44, { roundness: 0.2 }), [74, -150, -6], [0, 0, 8])
    if (sp.maskEyes === 'none') sp.maskEyes = 'bat'
    top = Math.max(top, 0.9)
  } else if (sp.hat === 'batears') {
    // just the pointed ears, in the hat colour (pair with a dark head for a full mask look)
    add(80, hatC, S('cone', 56, 90, 48, { roundness: 0.15 }), [-70, -138, -4], [0, 0, -10])
    add(80, hatC, S('cone', 56, 90, 48, { roundness: 0.15 }), [70, -138, -4], [0, 0, 10])
    top = Math.max(top, 0.9)
  } else if (sp.hat === 'tophat') {
    add(80, hatC, S('cylinder', 300, 16, 300, { topScale: 1 }), [0, -98, 0], [-4, 0, 0])
    add(79, hatC, S('cylinder', 176, 176, 176, { topScale: 1 }), [0, -188, -4])
    add(78, hatA, S('cylinder', 180, 26, 180, { topScale: 1 }), [0, -116, -4])
    top = Math.max(top, 1.12)
  } else if (sp.hat === 'crown') {
    add(80, hatC, S('cylinder', 214, 44, 214, { topScale: 1 }), [0, -108, -6])
    ;[[-64, -150, 22, -14], [0, -160, 34, 0], [64, -150, 22, 14]].forEach(([x, y, z, r], i) =>
      add(79 - i, hatC, S('cone', 48, 62, 40, { roundness: 0.3 }), [x, y, z], [0, 0, r]))
    add(76, hatA, S('sphere', 22, 22, 14), [0, -110, 104])
    top = Math.max(top, 0.86)
  }

  // ---- LEGO stud on top when nothing covers it ----
  if (sp.shape === 'block' && !hasHat && hair === 'none') {
    add(85, skin, S('cylinder', 118, 40, 118, { roundness: 0.25, topScale: 1, bottomScale: 1 }), [0, -134, 0])
    top = Math.max(top, 0.66)
  }

  // ---- toothy grin (drawn with parts: red lips, yellow teeth) ----
  if (sp.mouth === 'toothy') {
    add(74, '#b3262e', S('sphere', 150, 70, 18), [0, ey + 50, 106], [-6, 0, 0])
    add(73, '#f3dd6a', S('cube', 120, 34, 14, { roundness: 0.9, topScale: 1, bottomScale: 0.7 }), [0, ey + 46, 113], [-6, 0, 0])
  }

  // ---- spider web + eye rims ----
  const patC = hex(sp.patternColor, '#111111')
  // mask eyes: big white lenses drawn as parts (they sit on masks / cowls, where engine eyes are hidden)
  const me = sp.maskEyes === 'none' && sp.eyeRims ? 'spider' : sp.maskEyes
  if (me === 'spider' || me === 'bat') {
    const rx = (me === 'bat' ? 36 : 42) * gap, z = sp.hat === 'cowl' ? 122 : 110
    const lensW = me === 'bat' ? 60 : 72, lensH = me === 'bat' ? 22 : 50, tilt = me === 'bat' ? 20 : 24
    for (const s of [-1, 1]) {
      if (me === 'spider') add(72, patC, S('sphere', lensW + 16, lensH + 14, 18), [s * rx, ey - 4, z - 4], [0, s * 18, s * tilt])
      add(71, '#f6f4fa', S('sphere', lensW, lensH, 16), [s * rx, ey - 4, z + 2], [0, s * 18, s * tilt])
    }
  }
  if (sp.pattern === 'web') {
    // thin slabs through the head show as meridian lines; thin discs show as rings around it
    // thin discs through the centre (meridians) + slices (rings): their rims show as web lines on the head
    const R = 246, disc = (w, d) => S('cylinder', w, 3, d, { roundness: 0, topScale: 1, bottomScale: 1 })
    for (const ang of [0, 45, -45]) add(48, patC, disc(R, R), [0, 0, 0], [0, ang, 90])
    add(47, patC, disc(R * 0.87, R * 0.87), [0, -60, 0])
    add(47, patC, disc(R * 0.9, R * 0.9), [0, 50, 0])
  }

  // ---- props ----
  if (sp.prop === 'laptop') {
    // held in front, lid toward the viewer, with a little white ">_" glyph on the lid
    add(86, '#1f1e24', S('cube', 150, 96, 12, { roundness: 0.1 }), [-56, 136, 116], [-10, 20, 0])
    add(85, '#2c2b33', S('cube', 156, 12, 84, { roundness: 0.1 }), [-50, 184, 82], [0, 20, 0])
    add(84, '#e9e9ee', S('cube', 13, 13, 6, { roundness: 0 }), [-74, 130, 124], [-10, 20, 0])
    add(84, '#e9e9ee', S('cube', 28, 9, 6, { roundness: 0 }), [-44, 140, 124], [-10, 20, -35])
  }

  // ---- cheek scar (a little cross) ----
  if (sp.scar) {
    const sc = '#8c4a32'
    add(50, sc, S('cube', 8, 46, 6, { roundness: 1 }), [54, ey + 30, 104], [0, 22, 38])
    add(50, sc, S('cube', 30, 6, 6, { roundness: 1 }), [54, ey + 26, 104], [0, 22, 0])
  }

  // ---- brows ----
  if (sp.brows !== 'none') {
    const b = { soft: [34, 7, 0], straight: [40, 10, 0], thick: [46, 15, 0], angry: [40, 11, 16], worried: [38, 9, -16] }[sp.brows] || [36, 9, 0]
    const bx = 34 * gap, by = ey - 30 * clamp(sp.eyeHeight, 0.5, 1.6) - 4
    add(75, browC, S('cube', b[0], b[1], 10, { roundness: 1 }), [-bx, by, 112], [0, 0, b[2]])
    add(75, browC, S('cube', b[0], b[1], 10, { roundness: 1 }), [bx, by, 112], [0, 0, -b[2]])
  }

  // ---- glasses ----
  const gx = 38 * gap, gy = ey - 2
  if (sp.glasses === 'rims') {
    add(65, frame, S('cube', 168 * Math.min(1.15, gap), 10, 12, { roundness: 0.5 }), [0, gy - 22, 110])
  } else if (sp.glasses === 'round') {
    add(66, lens, S('cylinder', 62, 12, 62, { topScale: 1 }), [-gx, gy, 108], [90, -16, 0])
    add(66, lens, S('cylinder', 62, 12, 62, { topScale: 1 }), [gx, gy, 108], [90, 16, 0])
    add(64, frame, S('cube', 22, 6, 8, { roundness: 1 }), [0, gy - 6, 116])
  } else if (sp.glasses === 'square' || sp.glasses === 'gothic') {
    add(66, lens, S('cube', 66, 44, 12, { roundness: 0.35 }), [-gx, gy, 106], [0, -16, 0])
    add(66, lens, S('cube', 66, 44, 12, { roundness: 0.35 }), [gx, gy, 106], [0, 16, 0])
    add(64, sp.glasses === 'gothic' ? frame : lens, S('cube', 24, 7, 8, { roundness: 1 }), [0, gy - 8, 116])
    if (sp.glasses === 'gothic') {
      // chrome crosses on the temples
      for (const s of [-1, 1]) {
        add(63, frame, S('cube', 10, 36, 10, { roundness: 0.6 }), [s * 114, gy - 4, 46], [0, s * 62, 0])
        add(62, frame, S('cube', 10, 10, 28, { roundness: 0.6 }), [s * 116, gy - 10, 46], [0, s * 62, 0])
      }
    }
  } else if (sp.glasses === 'y2k') {
    add(66, lens, S('cube', 196 * Math.min(1.1, gap), 46, 18, { roundness: 1 }), [0, gy, 104])
    add(30, frame, S('diamond', 20, 26, 14, { roundness: 0 }), [-104 * Math.min(1.1, gap), gy, 64])
    add(30, frame, S('diamond', 20, 26, 14, { roundness: 0 }), [104 * Math.min(1.1, gap), gy, 64])
  }

  // keep the 16 most important parts, in their original order
  const kept = parts.map((p, i) => ({ ...p, i })).sort((a, b) => b.pri - a.pri).slice(0, 16).sort((a, b) => a.i - b.i)

  const mouthOf = {
    smile: { shape: 'curve', curve: 45, width: 20, height: 6 },
    grin: { shape: 'curve', curve: 75, width: 30, height: 8 },
    flat: { shape: 'curve', curve: 0, width: 18, height: 5 },
    frown: { shape: 'curve', curve: -45, width: 24, height: 6 },
    open: { shape: 'ellipse', curve: 0, width: 13, height: 15 },
    toothy: {},
  }[sp.mouth]
  const es = clamp(sp.eyeSize, 0.4, 1.8)
  const character = {
    name: String(name || 'Head').slice(0, 120),
    body: { primary, nodes: kept.map(p => p.node) },
    // the engine draws eyes over everything: behind shades they take the lens colour so lenses read solid
    colors: { body: skin, eyes: ['round', 'square', 'y2k', 'gothic'].includes(sp.glasses) ? lens : hex(sp.eyeColor, '#16110e') },
    style: { outline: { enabled: clamp(sp.outlineWidth, 0, 12) > 0, color: hex(sp.outline, '#141312'), width: clamp(sp.outlineWidth, 0, 12), opacity: 1 } },
    face: {
      eyes: { width: clamp(es, 0.1, 4), height: clamp(es * clamp(sp.eyeHeight, 0.4, 2), 0.1, 4), gap: clamp(gap, 0, 4), shiftY: eyeY },
      nose: { enabled: !!sp.nose, shape: 'rounded', roundness: 1, width: 14, height: 10, x: 0, y: 22 + ey * 0.6, angle: 0 },
      mouth: mouthOf && sp.mouth !== 'toothy' ? { enabled: true, ...mouthOf, x: 0, y: 40 + ey * 0.6, angle: 0 } : { enabled: false, shape: 'curve', curve: 0, width: 10, height: 4, x: 0, y: 40, angle: 0 },
      perspective: 1,
    },
  }
  return { character, top: +top.toFixed(3) }
}

// ---------- image → spec (colours picked from the picture) ----------
const toHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const sat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0 }

/** dominant colour of a region (quantised histogram), skipping transparent / near-background pixels */
function dominant(data, w, h, x0, y0, x1, y1, bg) {
  const bins = new Map()
  for (let y = Math.floor(y0 * h); y < y1 * h; y++) for (let x = Math.floor(x0 * w); x < x1 * w; x++) {
    const i = (y * w + x) * 4
    if (data[i + 3] < 128) continue
    const c = [data[i], data[i + 1], data[i + 2]]
    if (bg && Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) < 40) continue
    const k = (c[0] >> 5) << 6 | (c[1] >> 5) << 3 | (c[2] >> 5)
    const e = bins.get(k) || { n: 0, r: 0, g: 0, b: 0 }
    e.n++; e.r += c[0]; e.g += c[1]; e.b += c[2]; bins.set(k, e)
  }
  const list = [...bins.values()].sort((a, b) => b.n - a.n).map(e => ({ n: e.n, c: [e.r / e.n, e.g / e.n, e.b / e.n] }))
  return list
}

/** Look at a head picture and guess skin, hair or hat colours. Works on an HTMLImageElement / ImageBitmap. */
export function specFromImage(img) {
  const N = 72
  const cv = document.createElement('canvas'); cv.width = N; cv.height = N
  const cx = cv.getContext('2d', { willReadFrequently: true })
  const s = Math.min(img.width, img.height)
  cx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, N, N)
  const { data } = cx.getImageData(0, 0, N, N)
  // background = the corners' colour
  const corners = dominant(data, N, N, 0, 0, 0.08, 0.08).concat(dominant(data, N, N, 0.92, 0.92, 1, 1))
  const bg = corners.length ? corners[0].c : null
  const outline = dominant(data, N, N, 0, 0, 1, 1, bg).map(e => e.c).find(c => lum(c) < 45)
  // skin: middle of the face, ignoring very dark ink; prefer a skin-like (warm, r>g>b) colour
  const skinish = ([r, g, b]) => r >= g && g >= b - 6 && r - b > 25 && sat([r, g, b]) > 0.12 && sat([r, g, b]) < 0.8
  const mid = dominant(data, N, N, 0.25, 0.35, 0.75, 0.8, bg).filter(e => lum(e.c) > 40)
  const skinE = mid.slice(0, 6).find(e => skinish(e.c)) || mid[0]
  const skin = skinE ? skinE.c : [198, 138, 91]
  const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 70
  // top band: hair or hat (never the skin itself)
  const topL = dominant(data, N, N, 0.2, 0.05, 0.8, 0.33, bg).filter(e => lum(e.c) > 18 && !near(e.c, skin))
  const topC = topL.find(e => Math.abs(lum(e.c) - lum(skin)) > 30 || sat(e.c) - sat(skin) > 0.25)
  const spec = { ...DEFAULT_SPEC, skin: toHex(skin), outline: outline ? toHex(outline) : '#141312' }
  if (topC) {
    const c = topC.c
    if (sat(c) > 0.35 && lum(c) > 60 && !skinish(c)) {  // bright, colourful (not skin) top → it's a hat (cap)
      spec.hat = 'cap'; spec.hatColor = toHex(c); spec.hair = 'none'
      const second = topL.find(e => e !== topC && sat(e.c) > 0.3 && Math.abs(lum(e.c) - lum(c)) > 15)
      const lower = dominant(data, N, N, 0.25, 0.3, 0.9, 0.5, bg).find(e => sat(e.c) > 0.3 && e.c !== c)
      spec.hatAccent = toHex((lower || second || { c }).c)
    } else {                                          // darker top → hair
      spec.hair = topL.length && topC.n > N * 4 ? 'short' : 'none'; spec.hairColor = toHex(c)
    }
  } else spec.hair = 'none'
  // eyes / brows: the darkest colour in the eye band
  const eyeBand = dominant(data, N, N, 0.25, 0.4, 0.75, 0.62, bg).map(e => e.c).filter(c => lum(c) < 70)
  if (eyeBand[0]) { spec.eyeColor = toHex(eyeBand[0]); spec.browColor = toHex(eyeBand[0]) }
  return spec
}
