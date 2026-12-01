// Character for @bible-strong/avatar-web — built to match the reference look:
// brown skin, black afro, silver earrings, brown jacket, red tie, grey jeans, black/red sneakers.
const SKIN = '#8d5a36'
const HAIR = '#171515'
const s = (type, width, height, depth, extra = {}) => ({ type, width, height, depth, roundness: 1, ...extra })
const node = (color, surface, position, rotation = [0, 0, 0], followsHead = true) => ({
  color, followsHead, surface, position, rotation,
})

export const character = {
  name: 'Cursor Buddy',
  body: {
    primary: s('sphere', 240, 230, 230),
    nodes: [
      // head only — the body is a physics skeleton drawn by cursor-avatar.html
      // afro
      node(HAIR, s('sphere', 280, 180, 250), [0, -80, -15]),
      node(HAIR, s('sphere', 112, 112, 112), [-116, -42, -25]),
      node(HAIR, s('sphere', 112, 112, 112), [116, -42, -25]),
      node(HAIR, s('sphere', 132, 120, 130), [-62, -146, -20]),
      node(HAIR, s('sphere', 132, 120, 130), [62, -146, -20]),
      // ears + earrings
      node(SKIN, s('sphere', 46, 58, 36), [-118, 12, 0]),
      node(SKIN, s('sphere', 46, 58, 36), [118, 12, 0]),
      node('#dfe4ea', s('sphere', 18, 18, 18), [-122, 44, 4]),
      node('#dfe4ea', s('sphere', 18, 18, 18), [122, 44, 4]),
      // glasses top rim
      node('#141312', s('cube', 168, 10, 12, { roundness: 0.5 }), [0, -24, 110]),
    ],
  },
  colors: { body: SKIN, eyes: '#16110e' },
  style: { outline: { enabled: true, color: '#141312', width: 5, opacity: 1 } },
  face: {
    eyes: { width: 0.85, height: 0.8, gap: 1.05, shiftY: 0.04 },
    nose: { enabled: true, shape: 'rounded', roundness: 1, width: 14, height: 10, x: 0, y: 24, angle: 0 },
    mouth: { enabled: true, shape: 'curve', curve: 30, width: 18, height: 6, x: 0, y: 40, angle: 0 },
    perspective: 1,
  },
}
