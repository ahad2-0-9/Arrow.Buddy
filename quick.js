// Instant commands: everyday requests (volume, media, open/close/minimize an app, tabs) are done right here on the PC
// in a few milliseconds, without asking Claude. Anything this doesn't fully understand goes to Claude as before.
const path = require('path')
const routines = require('./routines')
const { spawn, execFile } = require('child_process')

const HANDS = path.join(__dirname, 'hands', 'target', 'release', 'arrow-hands.exe')
const EARS = path.join(__dirname, 'ears', 'ears.exe')

// spoken app name -> what to launch, and what to look for in window titles
const APPS = {
  notepad: ['notepad', 'notepad'], chrome: ['chrome', 'chrome'], 'google chrome': ['chrome', 'chrome'], edge: ['msedge', 'edge'],
  'microsoft edge': ['msedge', 'edge'], firefox: ['firefox', 'firefox'], spotify: ['spotify:', 'spotify'],
  'file explorer': ['explorer', 'explorer'], explorer: ['explorer', 'explorer'], files: ['explorer', 'explorer'],
  calculator: ['calc', 'calculator'], settings: ['ms-settings:', 'settings'], paint: ['mspaint', 'paint'],
  word: ['winword', 'word'], excel: ['excel', 'excel'], powerpoint: ['powerpnt', 'powerpoint'], outlook: ['outlook', 'outlook'],
  discord: ['discord:', 'discord'], whatsapp: ['whatsapp:', 'whatsapp'], telegram: ['tg:', 'telegram'], steam: ['steam:', 'steam'],
  'vs code': ['code', 'visual studio code'], 'visual studio code': ['code', 'visual studio code'], vscode: ['code', 'visual studio code'],
  claude: ['claude:', 'claude'], terminal: ['wt', 'terminal'], 'command prompt': ['cmd', 'command prompt'], powershell: ['powershell', 'powershell'],
  'task manager': ['taskmgr', 'task manager'], 'control panel': ['control', 'control panel'], camera: ['microsoft.windows.camera:', 'camera'],
  photos: ['ms-photos:', 'photos'], youtube: ['https://youtube.com', 'youtube'], gmail: ['https://mail.google.com', 'gmail'],
}
const SITES = { youtube: 'https://youtube.com', gmail: 'https://mail.google.com', google: 'https://google.com', github: 'https://github.com' }
const appOf = s => { s = s.replace(/^(the|my)\s+/, '').replace(/\s+(app|window|application)$/, '').trim(); return APPS[s] ? { name: s, run: APPS[s][0], match: APPS[s][1] } : null }

function clean(text) {
  return String(text).toLowerCase().replace(/[.,!?;"]/g, ' ')
    .replace(/\b(hey )?(buddy|arrow|arrow buddy|jarvis|edith)\b/g, ' ')
    .replace(/\b(please|can you|could you|would you|will you|just|for me|now|quickly|real quick|right now|kindly)\b/g, ' ')
    .replace(/\s+/g, ' ').trim()
}

// one clause -> one action, or null if it isn't a simple command
function parse(c, last) {
  let m
  const num = s => ({ zero: 0, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, 'a hundred': 100, 'one hundred': 100, max: 100, full: 100, half: 50 })[s] ?? parseInt(s, 10)
  // volume
  if ((m = c.match(/^(?:set|turn|put|change|make)?\s*(?:the\s+)?(?:volume|sound)\s*(?:to|at|level to)?\s*(\d{1,3}|zero|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a hundred|one hundred|hundred|max|full|half)\s*(?:%|percent)?$/)) ||
      (m = c.match(/^(?:set|turn|put|change)\s+(?:it|the volume|volume|the sound)\s+(?:to|at)\s+(\d{1,3}|zero|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a hundred|hundred|max|full|half)\s*(?:%|percent)?$/)) ||
      (m = c.match(/^(\d{1,3})\s*(?:%|percent)\s+volume$/))) {
    const v = num(m[1]); if (Number.isFinite(v) && v >= 0 && v <= 100) return { kind: 'volume', arg: String(v), say: `Volume set to ${v}%.` }
  }
  if (/^(?:turn (?:it|the volume|the sound|volume) up|volume up|louder|increase (?:the )?volume|raise (?:the )?volume|make it louder)$/.test(c)) return { kind: 'volume', arg: '+10', say: 'Volume up.' }
  if (/^(?:turn (?:it|the volume|the sound|volume) down|volume down|quieter|lower (?:the )?volume|decrease (?:the )?volume|make it quieter)$/.test(c)) return { kind: 'volume', arg: '-10', say: 'Volume down.' }
  if (/^(?:mute|mute (?:it|the sound|the volume|everything|audio))$/.test(c)) return { kind: 'volume', arg: 'mute', say: 'Muted.' }
  if (/^(?:unmute|unmute (?:it|the sound|the volume|audio)|sound on)$/.test(c)) return { kind: 'volume', arg: 'unmute', say: 'Sound is back on.' }
  // media
  if (/^(?:pause|play|resume|stop)(?: (?:the|this) (?:music|song|video|track))?$|^(?:pause|play|resume) (?:music|it)$/.test(c)) return { kind: 'key', arg: 'playpause', say: 'Done.' }
  if (/^(?:next|skip)(?: (?:song|track|video))?$|^skip (?:this|it)$/.test(c)) return { kind: 'key', arg: 'nexttrack', say: 'Next track.' }
  if (/^(?:previous|last|go back a)(?: (?:song|track|video))$/.test(c)) return { kind: 'key', arg: 'prevtrack', say: 'Previous track.' }
  // tabs and shortcuts
  if (/^(?:open (?:a )?)?new tab$/.test(c)) return { kind: 'key', arg: 'ctrl+t', say: 'New tab open.' }
  if (/^close (?:the |this |that |current )?tab$/.test(c)) return { kind: 'key', arg: 'ctrl+w', say: 'Tab closed.' }
  // a named tab: "close the youtube tab", "switch to the gmail tab" -> the browser window showing it, by title
  if ((m = c.match(/^(close|switch to|go to|open|focus|show)\s+(?:the\s+)?(.+?)\s+tab$/))) {
    const t = m[2].replace(/^(my|this|that)\s+/, '').trim()
    return m[1] === 'close' ? { kind: 'tab', arg: 'close', app: { match: t }, say: `${cap(t)} tab closed.` }
                            : { kind: 'tab', arg: 'focus', app: { match: t }, say: `${cap(t)} tab in front.` }
  }
  if (/^(?:show (?:the )?desktop|minimize everything|minimize all(?: windows)?)$/.test(c)) return { kind: 'key', arg: 'win+d', say: 'Desktop.' }
  if (/^(?:switch windows|alt tab)$/.test(c)) return { kind: 'key', arg: 'alt+tab', say: 'Switched.' }
  // "open chrome with youtube and gmail" -> the browser opens the sites (the "and" part arrives as a bare clause)
  if ((m = c.match(/^(?:open|launch|start)\s+(?:up\s+)?(?:the\s+)?.+?\s+with\s+(.+)$/))) return parse('open ' + m[1].trim(), last)
  // open / go to a site
  if ((m = c.match(/^(?:open|launch|start|run|go to|bring up)\s+(.+)$/))) {
    const t = m[1].trim()
    if (SITES[t]) return { kind: 'open', arg: SITES[t], app: { match: t }, say: `Opening ${t}.` }
    const a = appOf(t); if (a) return { kind: 'open', arg: a.run, app: a, say: `Opening ${a.name}.` }
    if (/^[\w-]+\.(com|org|net|io|dev|ai|co|pk|uk)$/.test(t)) return { kind: 'open', arg: 'https://' + t, app: { match: t.split('.')[0] }, say: `Opening ${t}.` }
    return null
  }
  // window actions: "minimize chrome", "close it", "switch to spotify"
  if ((m = c.match(/^(minimize|minimise|maximize|maximise|close|quit|exit|restore|focus|switch to|go to|show|bring back)\s+(.+)$/))) {
    const action = { minimise: 'minimize', maximise: 'maximize', quit: 'close', exit: 'close', 'switch to': 'focus', 'go to': 'focus', show: 'focus', 'bring back': 'restore' }[m[1]] || m[1]
    const t = m[2].trim()
    const a = /^(it|that|this|this window|the window)$/.test(t) ? last : appOf(t)
    if (!a) return null
    const past = { minimize: 'minimized', maximize: 'maximized', close: 'closed', restore: 'restored', focus: 'in front' }[action]
    return { kind: 'window', arg: action, app: a, say: `${cap(a.name || a.match)} ${past}.` }
  }
  return null
}
// a bare site/app-with-a-page name ("gmail") right after an open clause means "open it too"
const isBare = t => !!(SITES[t] || /^[\w-]+\.(com|org|net|io|dev|ai|co|pk|uk)$/.test(t) || (APPS[t] && /^https?:/.test(APPS[t][0])))
const cap = s => s.charAt(0).toUpperCase() + s.slice(1)

const SEP = /\s*(?:\band then\b|\bthen\b|\band\b|,)\s*/
// the whole request -> a list of actions, or null (then Claude handles it)
function plan(text) {
  const c = clean(text); if (!c) return null
  const parts = c.split(SEP).filter(Boolean)
  const out = []; let last = null
  for (const p of parts) {
    const a = parse(p, last); if (!a) return null
    if (a.app) last = a.app
    out.push(a)
  }
  return out.length ? out : null
}

function hands(name, args) {
  return new Promise(res => {
    const p = spawn(HANDS, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: process.env })
    let s = ''; p.stdout.on('data', d => s += d)
    p.on('close', () => { try { const r = JSON.parse(s.trim().split('\n').pop()).result; res(r && !r.isError ? r : null) } catch { res(null) } })
    p.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) + '\n')
  })
}
const sleep = ms => new Promise(r => setTimeout(r, ms))
// one hands process for several calls in a row: click/move coordinates are in the pixels of the latest
// screenshot taken by the SAME process, so "look, then click" must share one
function handsSession() {
  const p = spawn(HANDS, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: process.env })
  let buf = '', id = 0; const wait = new Map()
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line), w = wait.get(m.id); if (w) { wait.delete(m.id); w(m.result && !m.result.isError ? m.result : null) } } catch {} } })
  p.on('close', () => { for (const w of wait.values()) w(null); wait.clear() })
  const call = (name, args) => new Promise(res => { const k = ++id; wait.set(k, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: k, method: 'tools/call', params: { name, arguments: args } }) + '\n') })
  return { call, close: () => p.stdin.end() }
}

async function run(a, justOpened, H = hands, zz = sleep) {
  if (a.kind === 'volume') return H !== hands ? !!(await H('volume', { arg: a.arg })) : new Promise(res => execFile(EARS, ['--speakers', a.arg], { windowsHide: true }, e => res(!e)))
  if (a.kind === 'key') return !!(await H('key', { keys: a.arg }))
  if (a.kind === 'open') return !!(await H('open', { target: a.arg }))
  if (a.kind === 'tab') {
    if (!(await H('window', { action: 'focus', match: a.app.match }))) return false
    if (a.arg === 'close') { await zz(60); return !!(await H('key', { keys: 'ctrl+w' })) }
    return true
  }
  if (a.kind === 'window') {
    // a window that was just opened takes a moment to appear: keep trying for up to 4 s
    const until = Date.now() + (justOpened ? 4000 : 0)
    do { if (await H('window', { action: a.arg, match: a.app.match })) return true; await zz(150) } while (Date.now() < until)
    return false
  }
  return false
}

// returns true if it handled the request (cb gets the same events as claude.ask), false to hand it to Claude
function tryQuick(text, cb) {
  const steps = plan(text); if (!steps) return false
  ;(async () => {
    let opened = false
    for (const a of steps) {
      const ok = await run(a, opened)
      if (!ok) { cb({ type: 'error', text: `I couldn't do that: ${a.say.replace(/\.$/, '').toLowerCase()}.` }); return }
      opened = a.kind === 'open'
    }
    cb({ type: 'done', text: steps.length > 1 ? steps.map(s => s.say.replace(/\.$/, '')).join(', ') + '.' : steps[0].say })
  })()
  return true
}

// ---------- live (hold-to-talk) executor ----------
// createLive(cb, { run, sleep }) -> { feed(fullText), finish(fullText) -> Promise<{leftover, ran}>, cancel() }
// fullText = every committed segment + the current partial. Clauses run once, as soon as a later clause
// boundary proves them complete (or on finish). "play X [by Y]" / "search X" on Spotify start typing early,
// once a word has survived two consecutive feeds. All hands calls go through one promise queue (never parallel).
//
// Spotify: the search runs through Spotify's own link (spotify:search:<query>), so it needs no keyboard focus
// and can be re-sent as each new word arrives (keys sent from the background were swallowed in testing).
// Play = click the big green play button on the top-result card, found by colour in a screenshot.
const zlib = require('zlib')
function decodePng(buf) {
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), ct = buf[25], bpp = ct === 6 ? 4 : 3
  const parts = []; let o = 8
  while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('ascii', o + 4, o + 8); if (t === 'IDAT') parts.push(buf.subarray(o + 8, o + 8 + n)); o += 12 + n }
  const raw = zlib.inflateSync(Buffer.concat(parts)), stride = w * bpp, px = Buffer.alloc(stride * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), row = y * stride
    for (let x = 0; x < stride; x++) {
      const A = x >= bpp ? px[row + x - bpp] : 0, B = y ? px[row - stride + x] : 0, C = x >= bpp && y ? px[row - stride + x - bpp] : 0
      let v = src[x]
      if (f === 1) v += A; else if (f === 2) v += B; else if (f === 3) v += (A + B) >> 1
      else if (f === 4) { const p = A + B - C, pa = Math.abs(p - A), pb = Math.abs(p - B), pc = Math.abs(p - C); v += pa <= pb && pa <= pc ? A : pb <= pc ? B : C }
      px[row + x] = v & 255
    }
  }
  return { w, h, bpp, px }
}
// the largest solid, round-ish patch of Spotify green on screen = the top result's play button
function findPlayButton({ w, h, bpp, px }) {
  const green = i => { const r = px[i], g = px[i + 1], b = px[i + 2]; return r < 90 && g > 170 && b > 60 && b < 150 && g - r > 110 }
  const seen = new Uint8Array(w * h); let best = null
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const k = y * w + x; if (seen[k] || !green(k * bpp)) continue
    let n = 0, x0 = x, x1 = x, y0 = y, y1 = y; const st = [k]; seen[k] = 1
    while (st.length) {
      const c = st.pop(), cx = c % w, cy = (c - cx) / w; n++
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy
      for (const d of [c - 1, c + 1, c - w, c + w]) if (d >= 0 && d < w * h && !seen[d] && Math.abs((d % w) - cx) <= 1 && green(d * bpp)) { seen[d] = 1; st.push(d) }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1
    if (bw >= 28 && bw <= 110 && Math.abs(bw - bh) <= bw * 0.25 && n / (bw * bh) > 0.5 && (!best || n > best.n)) best = { n, x: (x0 + x1) >> 1, y: (y0 + y1) >> 1 }
  }
  return best
}
const FILLER = new Set(['by', 'on', 'in', 'from', 'the', 'a', 'an', 'and', 'for', 'of', 'to', 'some', 'by the'])
const NOT_A_QUERY = /^(?:it|this|that|(?:the |this )?(?:music|song|video|track))$/

function parseSearch(c, last) {
  const m = c.match(/^(play|search(?: for)?|look up)\s+(.+)$/); if (!m) return null
  let q = m[2], platform = null, pm
  if ((pm = q.match(/^(.*?)\s+(?:on|in|from)\s+(spotify|youtube)$/))) { q = pm[1]; platform = pm[2] }
  q = q.replace(/\s+(?:on|in|from)(?:\s+(?:s|sp|spo|spot|spoti|spotif|y|yo|you|yout|youtu|youtub))?$/, '')
  q = q.replace(/^(?:the\s+)?(?:song|track|music|video)\s+(?=\S)/, '').trim()
  if (!q || NOT_A_QUERY.test(q)) return null
  const verb = m[1] === 'play' ? 'play' : 'search'
  const at = last && last.match
  platform = platform || (verb === 'play' ? (at === 'youtube' ? 'youtube' : 'spotify') : (at === 'spotify' || at === 'youtube' ? at : 'web'))
  return { verb, platform, words: q.split(' ') }
}
const tidy = words => { const w = words.slice(); while (w.length && FILLER.has(w[w.length - 1])) w.pop(); return w.join(' ') }

// clean() drops commas; a comma before a command verb is a clause boundary ("when i say x, open claude, open chrome")
const COMMA_CMD = /,\s*(?=(?:and\s+)?(?:open|launch|start|run|play|search|close|minimi[sz]e|maximi[sz]e|go to|switch to|mute|unmute|pause|skip|next|turn|set)\b)/gi
function liveClauses(text) {
  const c = clean(String(text).replace(COMMA_CMD, ' then ')); if (!c) return []
  const parts = c.split(SEP), out = []
  parts.forEach((p, i) => { p = p.trim(); if (p) out.push({ text: p, complete: i < parts.length - 1 }) })
  return out
}

// ---------- corrections: "no no no", "that's not what I meant", "undo", "stop" ----------
// UNDO: take back what was just done.  HALT: stop what's running without undoing anything.
const UNDO = /\b(?:no(?: no)+|nope|oh no|no wait|not that|that'?s not what i (?:meant|said|wanted)|not what i (?:meant|said|wanted)|scratch that|cancel (?:that|it)|undo(?: that| it)?|go back|revert(?: that| it)?|take (?:that|it) back|wrong one|my bad|never ?mind)\b/g
const HALT = /^(?:stop|wait|hold on|hang on|cancel)$/
// split a clause at its LAST correction: what came before is called off, what follows is the real request
function correction(text) {
  if (/^no$/.test(text)) return { undo: true, after: '', before: '' }
  if (HALT.test(text)) return { halt: true, after: '', before: '' }
  let m, last = null; UNDO.lastIndex = 0
  while ((m = UNDO.exec(text))) last = m
  if (!last) return null
  return { undo: true, before: text.slice(0, last.index).trim(), after: text.slice(last.index + last[0].length).replace(/^(?:i meant|i mean|actually|instead)\s+/, '').trim() }
}
// what reverses each instant action (null = nothing sensible to undo)
const KEY_UNDO = { playpause: 'playpause', nexttrack: 'prevtrack', prevtrack: 'nexttrack', 'ctrl+t': 'ctrl+w', 'ctrl+w': 'ctrl+shift+t', 'win+d': 'win+d', 'alt+tab': 'alt+tab', volumemute: 'volumemute', volumeup: 'volumedown', volumedown: 'volumeup' }
function getVolume(H) {
  if (H !== hands) return H('volume', { arg: 'get' }).then(r => r && r.volume !== undefined ? r : { volume: 50, muted: false })
  return new Promise(res => execFile(EARS, ['--speakers', 'get'], { windowsHide: true }, (e, out) => { try { res(JSON.parse(out)) } catch { res(null) } }))
}
function setVolume(H, v) {
  const go = arg => H !== hands ? H('volume', { arg }) : new Promise(res => execFile(EARS, ['--speakers', arg], { windowsHide: true }, () => res(true)))
  return go(String(v.volume)).then(() => go(v.muted ? 'mute' : 'unmute'))
}
function undoFor(a, H, before) {
  const m = a.app && a.app.match
  if (a.kind === 'volume') return before ? () => setVolume(H, before) : null
  if (a.kind === 'key') return KEY_UNDO[a.arg] ? () => H('key', { keys: KEY_UNDO[a.arg] }) : null
  if (a.kind === 'open') return /^https?:/.test(a.arg) ? () => H('key', { keys: 'ctrl+w' }) : m ? () => H('window', { action: 'close', match: m }) : null
  if (a.kind === 'tab' && a.arg === 'close') return async () => { await H('window', { action: 'focus', match: m }); return H('key', { keys: 'ctrl+shift+t' }) }
  if (a.kind === 'window') {
    if (a.arg === 'minimize' || a.arg === 'maximize') return () => H('window', { action: 'restore', match: m })
    if (a.arg === 'close' && a.app.run) return () => H('open', { target: a.app.run })
  }
  return null
}

// routine teaching / management phrases
const TEACH = /^(?:when|whenever|if) i say (.+)$/
const RECORD = /^(?:start learning|learn|teach you|record)\s+(.+)$/
const KNOWLEDGE = /\b(?:this|that|the)\s+(?:pdf|page|website|site|file|document|folder)\b|\b[\w-]+\.(?:com|org|net|io|dev|ai|co|pk|uk)\b|\beverything in\b|^https?:/
const RDONE = /^(?:done|that'?s it|that is it|that'?s all|save it|stop learning|finish|finished)$/
const RLIST = /^(?:what do you know|list (?:my )?routines|what routines do i have)$/
const RLOGIN = /^(?:run|do)\s+(.+?)\s+(?:when i log ?in|at log ?in|on log ?in|when i sign in)$/
const RFORGET = /^(?:forget|delete|remove)\s+(?:the\s+|my\s+)?(?:routine\s+)?(.+)$/

function createLive(cb, opts = {}) {
  const H = opts.run || hands, zz = opts.sleep || sleep
  const states = [], leftovers = [], says = [], history = []      // history: [{ say, undo }] newest last
  let claudeBusy = false
  let chain = Promise.resolve(), failed = null, cancelled = false, last = null, ran = 0, asked = 0
  let spotifyOpened = false, justOpened = false, prevOpen = false
  let rt = null                                                    // routine being taught: { mode: 'teach'|'record', name, steps }
  const step = text => cb({ type: 'step', text })
  const enqueue = fn => { chain = chain.then(async () => { if (failed || cancelled) return; try { await fn() } catch (e) { const m = e.message || String(e); if (opts.keepGoing) cb({ type: 'step', text: m }); else failed = m } }) }
  const need = async (name, args, what) => { if (!(await H(name, args))) throw new Error(what) }

  async function syncSpotify(st) {
    st.pending = false
    if (!st.begun) { step(spotifyOpened ? 'Searching Spotify' : 'Opening Spotify'); spotifyOpened = true; st.begun = true; st.typed = '' }
    const w = st.want
    if (w && w !== st.typed) { await need('open', { target: 'spotify:search:' + encodeURIComponent(w) }, "I couldn't search Spotify."); st.typed = w }
  }
  async function playSpotify() {
    step('Playing the top result')
    for (let i = 0; i < 6; i++) {                 // results take a moment to load (longer when Spotify just started)
      await zz(i ? 400 : 300)
      const S = H === hands ? handsSession() : { call: H, close() {} }
      try {
        const r = await S.call('screenshot', {}), img = r && r.content && r.content.find(c => c.type === 'image')
        if (!img) continue
        const btn = findPlayButton(decodePng(Buffer.from(img.data, 'base64')))
        if (btn) { if (!(await S.call('click', { x: btn.x, y: btn.y }))) throw new Error("I couldn't press play."); return }
      } finally { S.close() }
    }
    throw new Error("Spotify's search is up, but I couldn't find its play button.")
  }

  function search(st, s, complete) {
    st.kind = 'search'
    const stable = complete ? s.words : s.words.slice(0, commonPrefix(st.prev || [], s.words))
    st.prev = s.words
    const want = tidy(stable)
    if (s.platform === 'spotify') {
      last = { name: 'spotify', match: 'spotify' }
      if (want && want !== st.want) { st.want = want; if (!st.pending) { st.pending = true; enqueue(() => syncSpotify(st)) } }
      if (complete) {
        st.done = true
        const q = tidy(s.words); if (!q) { leftovers.push(s.words.join(' ')); return }
        st.want = q; st.pending = true
        enqueue(async () => { await syncSpotify(st); if (s.verb === 'play') { await playSpotify(); history.push({ say: `playing ${q}`, undo: () => H('key', { keys: 'playpause' }) }); opts.onPlayed && opts.onPlayed() } ran++; says.push(s.verb === 'play' ? `Playing ${q}` : `Searched Spotify for ${q}`) })
      }
      return
    }
    if (!complete) return
    st.done = true
    const q = tidy(s.words); if (!q) { leftovers.push(s.words.join(' ')); return }
    const yt = s.platform === 'youtube', playYt = yt && s.verb === 'play'
    const url = playYt ? 'https://duckduckgo.com/?q=' + encodeURIComponent('\\ ' + q + ' site:youtube.com/watch')
      : yt ? 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q) : 'https://www.google.com/search?q=' + encodeURIComponent(q)
    last = { name: s.platform, match: s.platform === 'youtube' ? 'youtube' : 'google' }
    enqueue(async () => { step(playYt ? `Playing ${q} on YouTube` : `Searching ${yt ? 'YouTube' : 'the web'} for ${q}`); await need('open', { target: url }, "I couldn't open the search."); ran++; says.push(playYt ? `Playing ${q}` : `Searched for ${q}`); history.push({ say: playYt ? `playing ${q}` : `the search for ${q}`, undo: () => H('key', { keys: 'ctrl+w' }) }); if (playYt && opts.onPlayed) opts.onPlayed() })
  }

  function feed(full, final = false) {
    if (cancelled) return
    liveClauses(full).forEach((p, i) => {
      const st = states[i] || (states[i] = {})
      if (st.done) return
      const complete = p.complete || final
      const c = correction(p.text)
      if (c) {
        if (c.before || c.after) {
          // "play mirza no no play pasoori": the first part is called off before it ever runs
          if (!c.after) { if (complete) { st.done = true; if (st.kind === 'search') step('Okay, not that') } return }
          p = { ...p, text: c.after }
        } else {
          if (!complete) return
          st.done = true; st.corr = true
          if (states[i - 1] && states[i - 1].corr) return            // "no. no, that's not what I meant" = one undo
          if (claudeBusy) { step('Stopped'); opts.onInterrupt && opts.onInterrupt(); return }   // Claude was mid-task: stop it
          if (c.halt) { step('Okay, stopped'); return }
          enqueue(async () => {
            const h = history.pop()
            if (!h) { step('Nothing to undo'); return }
            step('Undoing ' + h.say); await h.undo(); says.push('Undid ' + h.say)
          })
          return
        }
      }
      if (!opts._inner && complete && !st.seen) { st.seen = true; if (routineClause(p.text)) { st.done = true; return } }
      if (rt && rt.mode === 'teach') { if (!complete) return; st.done = true; return }
      const s = parseSearch(p.text, last)
      if (s && (st.kind === 'search' || !st.kind)) return search(st, s, complete)
      if (st.kind === 'search' || !complete) return        // a started search keeps its mode until complete; partial non-search waits
      st.done = true
      let a = parse(p.text, last)
      if (!a && prevOpen && isBare(p.text)) a = parse('open ' + p.text, last)
      prevOpen = !!a && a.kind === 'open'
      if (!a) { if (opts.onLeftover) { const t = p.text; asked++; enqueue(async () => { claudeBusy = true; try { await opts.onLeftover(t) } finally { claudeBusy = false } }) } else leftovers.push(p.text); return }
      if (a.app) last = a.app
      if (a.kind === 'open' && a.app && a.app.match === 'spotify') spotifyOpened = true
      enqueue(async () => {
        step(a.say.replace(/\.$/, ''))
        const before = a.kind === 'volume' ? await getVolume(H) : null
        if (!(await run(a, justOpened, H, zz))) throw new Error(`I couldn't do that: ${a.say.replace(/\.$/, '').toLowerCase()}.`)
        justOpened = a.kind === 'open'; ran++; says.push(a.say.replace(/\.$/, ''))
        const u = undoFor(a, H, before); if (u) history.push({ say: a.say.replace(/\.$/, '').toLowerCase(), undo: u })
      })
    })
  }
  // ---------- routines ----------
  const say1 = t => enqueue(async () => step(t))
  const canon = t => { let m; if ((m = t.match(/^(?:open|launch|start)\s+(?:up\s+)?(?:the\s+)?.+?\s+with\s+(.+)$/))) return 'open ' + m[1].trim(); const l = rt.steps[rt.steps.length - 1]; return l && /^open /.test(l) && isBare(t) ? 'open ' + t : t }
  function saveTaught() {
    const r = rt; rt = null; if (!r) return
    if (!r.steps.length) { say1(`I didn't catch any steps for ${r.name}`); return }
    const had = routines.get(r.name); routines.save(r.name, r.steps)
    say1(`Learned ${r.name}${had ? ' (replacing the old one)' : ''}: ${r.steps.join(', ')}`)
  }
  function runRoutine(r) {
    enqueue(async () => {
      step('Running ' + r.name)
      const inner = createLive(e => { if (e.type === 'step') cb(e) }, { ...opts, intercept: undefined, _inner: true,
        onLeftover: opts.onLeftover && (async t => { claudeBusy = true; try { await opts.onLeftover(t) } finally { claudeBusy = false } }) })
      const res = await inner.finish(r.steps.join(' then '))
      ran += res.ran; asked += res.asked || 0; if (res.leftover) leftovers.push(res.leftover)
      says.push('Ran ' + r.name)
      const hs = inner._history.slice()
      if (hs.length) history.push({ say: r.name, undo: async () => { for (const h of hs.reverse()) await h.undo() } })
      if (res.failed) throw new Error(res.failed)
    })
  }
  // one COMPLETE clause: true = handled here (don't run it normally)
  function routineClause(t) {
    let m
    if (rt && rt.mode === 'teach') { rt.steps.push(canon(t)); return true }
    if (rt && rt.mode === 'record' && RDONE.test(t)) { saveTaught(); return true }
    if (opts.intercept) {
      const r = opts.intercept(t)
      if (r && typeof r.then === 'function') { asked++; enqueue(() => r); return true }
      if (r) return true
    }
    if ((m = t.match(TEACH))) { rt = { mode: 'teach', name: m[1].trim(), steps: [] }; return true }
    if ((m = t.match(RECORD)) && !KNOWLEDGE.test(t)) { if (rt) saveTaught(); rt = { mode: 'record', name: m[1].trim(), steps: [] }; say1('Okay, show me. Say done when finished.'); return true }
    if (RLIST.test(t)) { const n = routines.list().map(r => r.name); say1(n.length ? 'I know: ' + n.join(', ') : "I don't know any routines yet"); return true }
    if ((m = t.match(RLOGIN))) {
      const r = routines.get(m[1]); say1(r ? `Okay, ${r.name} runs when you log in` : `I don't know ${m[1]}`)
      if (r) routines.save(r.name, r.steps, { onLogin: true })
      return true
    }
    if ((m = t.match(RFORGET)) && routines.get(m[1])) { const n = routines.get(m[1]).name; routines.forget(m[1]); say1('Forgot ' + n); return true }
    const r = routines.match(t)
    if (r) { runRoutine(r); return true }
    if (rt && rt.mode === 'record') rt.steps.push(canon(t))
    return false
  }
  function finish(full) {
    feed(full, true)
    if (rt) saveTaught()
    return chain.then(() => {
      const leftover = leftovers.join(' and ').trim()
      if (failed) cb({ type: 'error', text: failed })
      else if (!leftover && ran) cb({ type: 'done', text: says.join(', ') + '.' })
      return { leftover, ran, failed, asked }
    })
  }
  return { feed: t => feed(t), finish, commit() { if (rt && rt.mode === 'teach') saveTaught() }, cancel() { cancelled = true }, _history: history }
}
const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i }

// replay a saved routine outside a voice session (e.g. at login)
function runRoutine(name, cb, opts = {}) {
  const r = routines.get(name)
  if (!r) { cb({ type: 'step', text: `I don't know ${name}` }); return Promise.resolve({ leftover: '', ran: 0 }) }
  const live = createLive(cb, { ...opts, intercept: undefined, _inner: true })
  return live.finish(r.steps.join(' then '))
}

module.exports = { runRoutine, tryQuick, plan, createLive, decodePng, findPlayButton }
