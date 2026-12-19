// Alt+A: the mascot glides from your cursor to the top center of the screen and listens; a round listening orb opens below it.
// Claude (Claude Code, in the background) answers or does the job. When Claude acts on something on screen, the
// mascot flies from its perch to that spot together with the cursor, then gives a thumbs-up and flies home.
const { BrowserWindow, screen, globalShortcut, ipcMain } = require('electron')
const path = require('path')
const fs = require('fs')
const { spawn, execFileSync } = require('child_process')
const claude = require('./claude')
const quick = require('./quick')
const routines = require('./routines')
const triggers = require('./triggers')
const learn = require('./learn')

const HOTKEY = 'Alt+A'
let bar = null, broadcast = () => {}, hideTimer = null, homeTimer = null

// ---------- the mascot's flight: a tween of the point it hangs from ----------
// flight = { from, to, t0, ms, follow, onArrive } ; follow: fly back to the live cursor and let go when there
let flight = null, perched = null
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
function fly(to, ms, follow = false) {
  const from = point() || screen.getCursorScreenPoint()
  flight = { from, to, t0: Date.now(), ms, follow }
  return flight
}
function point() {
  if (!flight) return perched
  const t = Math.min(1, (Date.now() - flight.t0) / flight.ms)
  const to = flight.follow ? screen.getCursorScreenPoint() : flight.to
  const p = { x: Math.round(flight.from.x + (to.x - flight.from.x) * ease(t)), y: Math.round(flight.from.y + (to.y - flight.from.y) * ease(t)) }
  if (t >= 1) {
    const f = flight; flight = null
    perched = f.follow ? null : f.to
    if (f.follow) broadcast('buddy:mode', null)
    if (f.onArrive) f.onArrive()
  }
  return p
}
function goHome(delay = 0) {
  clearTimeout(homeTimer)
  homeTimer = setTimeout(() => {
    if (perched || flight) { broadcast('buddy:mode', 'fly'); fly(null, 560, true) } else broadcast('buddy:mode', null)
  }, delay)
}

// ---------- the ears: Windows' built-in speech recognizer (ears/ears.exe, offline, nothing to download) ----------
// first choice: Windows' online dictation (hands/src/ears.rs, accurate); backup: the offline recognizer (ears/ears.cs)
const ONLINE = path.join(__dirname, 'hands', 'target', 'release', 'arrow-ears.exe')
const EARS = path.join(__dirname, 'ears', 'ears.exe')
// the online engine could not be verified on this PC (it heard nothing in tests), so it stays off unless ARROW_ONLINE_EARS=1
let ears = null, live = null, streamOk = true, onlineOk = process.env.ARROW_ONLINE_EARS === '1'
// Whisper (whisper.cpp, base.en) transcribes what the mic recorded; the server stays warm so replies are quick
// the graphics-card build (about 0.2 s a sentence on the RTX 4060) when it is there, else the processor build (about 3 s)
const WHISPER = [path.join(__dirname, 'whisper', 'cuda', 'whisper-server.exe'), path.join(__dirname, 'whisper', 'Release', 'whisper-server.exe')].find(f => fs.existsSync(f))
// small.en (quantized) hears names and accents much better than base; base stays as the fallback
const WHISPER_MODEL = [path.join(__dirname, 'whisper', 'ggml-small.en-q5_1.bin'), path.join(__dirname, 'whisper', 'ggml-base.en.bin')].find(f => fs.existsSync(f))
const WHISPER_URL = 'http://127.0.0.1:47322/inference'
let whisper = null
function startWhisper() {
  if (whisper || !fs.existsSync(WHISPER) || !fs.existsSync(WHISPER_MODEL)) return
  const threads = String(Math.max(2, Math.min(8, require('os').cpus().length - 1)))
  whisper = spawn(WHISPER, ['-m', WHISPER_MODEL, '--host', '127.0.0.1', '--port', '47322', '-t', threads, '-l', 'en',
    '--prompt', 'Open Notepad. Minimize Chrome. Open a new tab. Close Spotify. Switch to File Explorer. Claude, VS Code, WhatsApp, Discord.'],
    { windowsHide: true, stdio: 'ignore', cwd: path.dirname(WHISPER) })
  whisper.on('exit', () => { whisper = null })
}
function stopWhisper() { stopWake(); stopVoice(); if (whisper) { try { whisper.kill() } catch {} whisper = null } }

// ---------- "Hey Arrow": always-on wake word (ears --wake, cheap; never mutes anything) ----------
let wake = null, wakeOn = false, asleep = false, seed = ''
// ---------- trigger words (triggers.js): run the instant a known phrase is heard ----------
const earsEnv = () => ({ ...process.env, ARROW_TRIGGERS: triggers.file() })
const quietly = ev => { if (ev.type === 'done') broadcast('buddy:mode', 'done'); else if (ev.type === 'error') notify(ev) }
let lastTrigger = null      // { phrase, until }: Whisper will hear the same words later; they must not run twice
function runTrigger(phrase, report) {
  const t = triggers.lookup(phrase); if (!t) return
  lastTrigger = { phrase: triggers.norm(phrase), until: Date.now() + 8000 }
  if (t.routine) quick.runRoutine(t.routine, report, liveOpts(report))
  else quick.createLive(report, liveOpts(report)).finish(t.cmd + ' then ')
}
/** drop a phrase a trigger already ran from what Whisper heard */
function scrub(text) {
  const lt = lastTrigger; if (!lt || Date.now() > lt.until || !text) return text
  const words = lt.phrase.split(' ').map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s,.!?-]+')
  const re = new RegExp('\\b' + words + '\\b[.,!?]?', 'i')
  if (!re.test(text)) return text
  lastTrigger = null
  return text.replace(re, ' ').replace(/^\s*(?:and|then)\b/i, '').replace(/\s+/g, ' ').trim()
}
function startWake() {
  if (!wakeOn || asleep || wake || ears || !buildEars()) return
  if (fs.existsSync(WHISPER_MODEL)) startWhisper()
  const p = wake = spawn(EARS, ['--wake', WHISPER_URL], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: earsEnv() })
  let buf = ''
  p.stdout.setEncoding('utf8')
  p.stdout.on('data', d => {
    buf += d; let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
      let e; try { e = JSON.parse(line) } catch { continue }
      if (e.t === 'trigger') { runTrigger(e.text, quietly); continue }
      if (e.t === 'wake' && wake === p) { wake = null; seed = String(e.text || '').trim(); open() }   // "Hey Arrow, open Spotify" runs at once
    }
  })
  p.on('exit', () => { if (wake === p) { wake = null; setTimeout(startWake, 3000) } })   // crashed: try again shortly
}
function stopWake() { const p = wake; wake = null; if (p) { try { p.stdin.write('stop\n') } catch {} setTimeout(() => { try { p.kill() } catch {} }, 300) } }

// ---------- speaking replies: Kokoro on this PC (voice "bm_george", a deep older British male), Windows voice if it's down ----------
// The mic of a live session pauses while it talks, so it doesn't hear itself.
const os = require('os'), http = require('http')
const KOKORO_PS1 = path.join(os.homedir(), 'Desktop', 'Kokoro-FastAPI', 'kokoro.ps1')
const VOICE = 'bm_george'
let kokoro = null, talker = null, talkN = 0, wavN = 0
function startVoice() {
  if (kokoro || !fs.existsSync(KOKORO_PS1)) return
  const req = http.get('http://127.0.0.1:8880/v1/audio/voices', { timeout: 800 }, r => { r.resume(); if (r.statusCode !== 200) launch() })
  req.on('error', launch); req.on('timeout', () => req.destroy())
  setTimeout(warmVoice, 1500)
  function launch() { setTimeout(warmVoice, 25000); if (kokoro) return; kokoro = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', KOKORO_PS1], { windowsHide: true, stdio: 'ignore' }); kokoro.on('exit', () => { kokoro = null }) }
}
function stopVoice() { if (kokoro) { try { execFileSync('taskkill', ['/pid', String(kokoro.pid), '/t', '/f'], { windowsHide: true }) } catch {} kokoro = null } }
// Kokoro streams its WAV with placeholder sizes; Windows' player wants real ones. Rebuild a clean header: fmt chunk + data chunk with real sizes
function fixWav(b) {
  let o = 12, fmt = null, data = null
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4); let n = b.readUInt32LE(o + 4)
    if (id === 'data') { data = b.subarray(o + 8); break }       // streaming size is bogus: data runs to the end
    if (id === 'fmt ') fmt = b.subarray(o + 8, o + 8 + n)
    o += 8 + n + (n & 1)
  }
  if (!fmt || !data) return null
  const h = Buffer.alloc(20 + fmt.length + 8)
  h.write('RIFF', 0); h.writeUInt32LE(4 + 8 + fmt.length + 8 + data.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(fmt.length, 16); fmt.copy(h, 20)
  h.write('data', 20 + fmt.length); h.writeUInt32LE(data.length, 24 + fmt.length)
  return Buffer.concat([h, data])
}
function kokoroWav(text) {
  return new Promise(res => {
    const body = JSON.stringify({ model: 'kokoro', input: text, voice: VOICE, response_format: 'wav', speed: 0.95 })
    const req = http.request('http://127.0.0.1:8880/v1/audio/speech', { method: 'POST', timeout: 15000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, r => {
      if (r.statusCode !== 200) { r.resume(); return res(null) }
      const parts = []; r.on('data', d => parts.push(d)); r.on('end', () => {
        res(fixWav(Buffer.concat(parts)))
      })
    })
    req.on('error', () => res(null)); req.on('timeout', () => req.destroy()); req.end(body)
  })
}
// Speed: each sentence is synthesized on its own (the next one while the first plays), common lines are cached,
// and sound plays in a hidden Electron window (instant) instead of a new PowerShell per line.
const clips = new Map()                       // sentence -> Promise<wav Buffer|null>
function synth(t) {
  if (!clips.has(t)) {
    const p = kokoroWav(t).then(w => { if (!w) clips.delete(t); return w })
    clips.set(t, p); if (clips.size > 80) clips.delete(clips.keys().next().value)
  }
  return clips.get(t)
}
let player = null
function getPlayer() {
  if (!player || player.isDestroyed()) {
    player = new BrowserWindow({ show: false, webPreferences: { autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false } })
    player.loadURL('data:text/html,<title>voice</title>')
  }
  return player
}
function playWav(buf) {
  const w = getPlayer(), url = 'data:audio/wav;base64,' + buf.toString('base64')
  const go = () => w.webContents.executeJavaScript(`new Promise(r => { const a = window._a = new Audio(${JSON.stringify(url)}); a.onended = a.onerror = () => r(); a.play().catch(() => r()) })`).catch(() => {})
  return w.webContents.isLoading() ? new Promise(r => w.webContents.once('did-finish-load', () => go().then(r))) : go()
}
// pause() fires no "ended", so end it by hand or the line's promise never settles
function stopPlaying() { if (player && !player.isDestroyed()) player.webContents.executeJavaScript('window._a && (window._a.pause(), window._a.onended && window._a.onended())').catch(() => {}) }
let hush = false   // talked over: the rest of that reply stays unsaid
/** cut Arrow off mid-sentence (you talked over it, or opened a new session) */
function stopSpeech() {
  sayGen++; chain = Promise.resolve(); stopPlaying()
  if (talker) { try { talker.kill() } catch {} talker = null }
  clearTimeout(reply.ack); hush = true
  broadcast('buddy:talk', false)
}
async function playLine(line, wav, g = sayGen) {
  const s = ears
  if (s) { try { s.stdin.write('pause\n') } catch {} }
  broadcast('buddy:talk', true)
  if (wav) await playWav(wav)
  else await new Promise(res => { const t = talker = spawn(EARS, ['--say', line, '--voice', 'David'], { windowsHide: true, stdio: 'ignore' }); t.on('exit', () => { if (talker === t) talker = null; res() }) })
  if (g !== sayGen) return            // cut off: stopSpeech already tidied up
  broadcast('buddy:talk', false)
  if (s && ears === s) { try { s.stdin.write('resume\n') } catch {} }
}
const sentences = t => (t.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [t]).map(x => x.trim()).filter(Boolean)
let sayGen = 0, chain = Promise.resolve()
/** speak up to two sentences; queue: true = after what is already being said (else it interrupts) */
function sayAloud(text, { queue = false, max = 2 } = {}) {
  text = String(text || '').replace(/[*_#`>]/g, '').replace(/\s+/g, ' ').trim()
  if (!text || !buildEars()) return
  if (!queue) { sayGen++; stopPlaying(); if (talker) { try { talker.kill() } catch {} talker = null } chain = Promise.resolve() }
  const g = sayGen
  const jobs = sentences(text).slice(0, max).map(x => x.slice(0, 220)).map(x => ({ x, p: synth(x) }))
  for (const j of jobs) chain = chain.then(async () => { if (g !== sayGen) return; const w = await j.p; if (g === sayGen) await playLine(j.x, w, g) })
}
// a Claude reply streams in: say its first sentence as soon as it is written, the rest when it is done
let reply = { buf: '', said: '', ack: 0 }
function replyStart() { hush = false; clearTimeout(reply.ack); reply = { buf: '', said: '', ack: setTimeout(() => { if (!reply.buf) sayAloud('One moment, sir.') }, 1800) } }
function replyChunk(t) {
  clearTimeout(reply.ack); reply.buf += t
  if (reply.said || hush) return
  const m = reply.buf.match(/^\s*(.{12,}?[.!?])\s/)
  if (m) { reply.said = m[1].trim(); sayAloud(reply.said) }
}
function sayReply(text) {
  clearTimeout(reply.ack)
  const said = reply.said, t = String(text || '').trim(); reply = { buf: '', said: '', ack: 0 }
  if (hush) { hush = false; return }
  if (!said) return sayAloud(t)
  const i = t.indexOf(said); const rest = i >= 0 ? t.slice(i + said.length) : ''
  if (rest.trim()) sayAloud(rest, { queue: true, max: 1 })
}
// ready-made lines, so the common ones start instantly
function warmVoice() { for (const t of ['One moment, sir.', 'Very good, sir.', 'Done.', 'Going to sleep.']) synth(t) }
function buildEars() {
  if (fs.existsSync(EARS)) return true
  try {   // compile it with the C# compiler that ships with Windows
    const fw = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319')
    const gac = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'assembly', 'GAC_MSIL', 'System.Speech')
    const dir = fs.readdirSync(gac).map(d => path.join(gac, d, 'System.Speech.dll')).find(f => fs.existsSync(f))
    execFileSync(path.join(fw, 'csc.exe'), ['/nologo', '/optimize', '/target:exe', '/out:' + EARS, '/r:' + dir, path.join(__dirname, 'ears', 'ears.cs')], { windowsHide: true })
    return fs.existsSync(EARS)
  } catch (e) { console.log('[ask] could not build ears:', e.message); return false }
}
// shared by the voice session and typed requests: Claude for the rest, background learning, corrections
function liveOpts(report, extra = {}) {
  return {
    keepGoing: true,
    onLeftover: t => new Promise(res => { broadcast('buddy:mode', 'think'); replyStart(); claude.ask(t, ev => { report(ev); if (ev.type === 'done' || ev.type === 'error') res() }) }),
    onInterrupt: () => claude.stop(),     // "no no no" while Claude works: stop it
    // "learn this PDF / page / site": runs in the background, the session carries on
    intercept: t => {
      // "shall I carry on?" (the 15% usage guard) waits for a yes or no
      if (claude.awaitingOk()) {
        const c = t.toLowerCase().replace(/[^a-z' ]/g, ' ').trim()
        if (/^(yes|yeah|yep|yup|sure|go ahead|carry on|continue|do it|okay|ok|please do)\b/.test(c)) { claude.confirm(true); return Promise.resolve() }
        if (/^(no|nope|nah|don't|do not|leave it|cancel|stop)\b/.test(c)) { claude.confirm(false); report({ type: 'done', text: 'Very good, sir. I will leave it.' }); return Promise.resolve() }
      }
      if (/^(?:go to sleep|stop listening for me|sleep mode|stop the wake word)$/.test(t)) { asleep = true; stopWake(); report({ type: 'step', text: "Sleeping. Press Alt+A to wake me." }); sayAloud('Going to sleep.'); return Promise.resolve() }
      const job = learn.parseCommand(t); if (!job) return null
      learn.start(job, ev => { notify(ev); if (ev.type === 'done') claude.refreshKnowledge(learn.kdir()) })
      report({ type: 'step', text: job.kind === 'forget' ? 'Forgetting it' : 'Learning it in the background' })
      return Promise.resolve()
    },
    ...extra,
  }
}
// background news (learning finished): show it if the bar is up, and let the mascot react
function notify(ev) {
  if (ev.type === 'step') return toBar('ask:status', ev.text)
  broadcast('buddy:mode', ev.type === 'done' ? 'done' : 'oops')
  toBar('ask:status', ev.text)
  sayAloud(ev.text)
}

// hold-to-talk: ears --stream prints partial/segment/end lines; quick.createLive acts on them as they arrive
function listenStream() {
  if (!buildEars()) return false
  if (fs.existsSync(WHISPER_MODEL)) startWhisper()
  const p = ears = spawn(EARS, ['--stream', WHISPER_URL], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: earsEnv() })
  const stopEars = () => { try { p.stdin.write('stop\n') } catch {} }
  // during the session: show progress, cheer briefly, then go back to listening (no flying home, no closing)
  const during = ev => {
    if (ev.type === 'done' || ev.type === 'error') {
      broadcast('buddy:mode', ev.type === 'done' ? 'done' : 'oops')
      toBar('ask:status', ev.text)
      sayReply(ev.text)
      setTimeout(() => { if (ears === p) broadcast('buddy:mode', 'listen') }, 1400)
    } else handle(ev)
  }
  const l = live = quick.createLive(during, liveOpts(during, { onPlayed: stopEars }))   // music/video started: stop listening so you can hear it
  const segs = []
  if (seed) { const t = seed; seed = ''; setTimeout(() => { if (ears !== p) return; segs.push(t); l.feed(full('')); l.commit(); toBar('ask:ear', { t: 'partial', text: shown('') }) }, 0) }
  let buf = '', muted = false, got = false, ended = false
  // a pause mid-sentence ("open spotify and play ... mirza") must not run the half: hold a segment that ends
  // on a dangling word until the rest arrives (or 2.5 s pass)
  const DANGLE = /\b(?:play|open|go to|search|search for|look up|type|write|say|and|then|to|for|the|a|an|with|on|in|of|my|called|named|by|about|learn|find|show me|um|uh)$/i
  let held = '', heldT = 0
  const full = cur => segs.map(t => t + ' then ').join('') + [held, cur].filter(Boolean).join(' ')
  const shown = cur => [...segs, held, cur].filter(Boolean).join(' ').trim()      // what the bar shows
  const flushHeld = () => { clearTimeout(heldT); if (!held || ears !== p) return; segs.push(held); held = ''; l.feed(full('')); l.commit() }
  const onSegment = text => {
    text = [held, scrub(String(text || '').trim())].filter(Boolean).join(' '); held = ''; clearTimeout(heldT)
    if (!text) return
    if (DANGLE.test(text.replace(/[\s.,!?…-]+$/, ''))) { held = text; heldT = setTimeout(flushHeld, 2500); l.feed(full('')); return }
    segs.push(text); l.feed(full('')); l.commit()
  }
  const fallback = why => {
    if (ears !== p) return
    console.log('[ask] ears --stream failed (' + why + '), using --whisper fallback')
    streamOk = false; ears = null; live = null; l.cancel(); try { p.kill() } catch {}
    listen()
  }
  const timer = setTimeout(() => { if (!got) fallback('no output in 2 s') }, 2000)
  const end = async () => {
    if (ended || ears !== p) return
    clearTimeout(heldT); if (held) { segs.push(held); held = '' }
    ended = true; clearTimeout(timer); ears = null; live = null
    const text = shown('')
    if (!text) { toBar('ask:ear', { t: 'none' }); return }
    toBar('ask:ear', { t: 'final', text })
    broadcast('buddy:mode', 'think')
    const r = await l.finish(full(''))
    if (r.leftover) { toBar('ask:sent', r.leftover); toClaude(r.leftover) }
    else if (!r.ran && !r.asked) toClaude(text)
    else if (!r.ran) handle({ type: 'done', text: 'Done.' })
  }
  p.stdout.setEncoding('utf8')
  p.stdout.on('data', d => {
    buf += d; let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
      let e; try { e = JSON.parse(line) } catch { continue }
      got = true
      if (e.t === 'muted') muted = true
      if (e.t === 'unmuted') muted = false
      if (ears !== p) return
      if (e.t === 'trigger') { runTrigger(e.text, during); continue }
      if (e.t === 'barge') { stopSpeech(); try { p.stdin.write('resume\n') } catch {} continue }
      if (e.t === 'partial') { e.text = scrub(e.text); l.feed(full(e.text)); toBar('ask:ear', { t: 'partial', text: shown(e.text) }) }
      else if (e.t === 'segment') { onSegment(e.text); toBar('ask:ear', { t: 'partial', text: shown('') }) }
      else if (e.t === 'end') end()
      else toBar('ask:ear', e)
    }
  })
  p.on('exit', code => {
    clearTimeout(timer)
    if (muted) spawn(EARS, ['--speakers', 'unmute'], { windowsHide: true, stdio: 'ignore' })
    if (ears !== p) return
    if (!got || code) fallback('exit ' + code); else end()
  })
  return true
}
function toBar(t, d) { if (bar && !bar.isDestroyed()) bar.webContents.send(t, d) }
function listen() {
  stopListening()
  if (streamOk && !(onlineOk && fs.existsSync(ONLINE)) && listenStream()) return
  const to = (t, d) => bar && !bar.isDestroyed() && bar.webContents.send(t, d)
  const online = onlineOk && fs.existsSync(ONLINE)
  if (!online && !buildEars()) { to('ask:ear', { t: 'error', text: 'Voice input is not available. Type instead.' }); return }
  const useWhisper = !online && fs.existsSync(WHISPER_MODEL)
  if (useWhisper) startWhisper()
  const p = ears = spawn(online ? ONLINE : EARS, useWhisper ? ['--whisper', WHISPER_URL] : [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let buf = '', muted = false
  p.stdout.setEncoding('utf8')
  p.stdout.on('data', d => {
    buf += d; let nl
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
      let e; try { e = JSON.parse(line) } catch { continue }
      if (e.t === 'muted') muted = true
      if (e.t === 'unmuted') muted = false
      if (ears !== p) return
      if (online && e.t === 'error') { console.log('[ask] online dictation unavailable:', e.code, e.text); onlineOk = false; ears = null; listen(); return }
      to('ask:ear', e)
      if (e.t === 'final') { ears = null; send(e.text) }
    }
  })
  // never leave the speakers muted, even if the ears were killed mid-listen
  p.on('exit', () => { if (ears === p) ears = null; if (muted) spawn(EARS, ['--speakers', 'unmute'], { windowsHide: true, stdio: 'ignore' }) })
}
function stopListening() { if (live) { live.cancel(); live = null } const p = ears; ears = null; if (p) { try { p.stdin.write('stop\n') } catch {} setTimeout(() => { try { p.kill() } catch {} }, 400) } }

// ---------- the ask bar ----------
const ORB = 170   // small: a compact square of heat orbs under the mascot
function open() {
  if (ears && live) { try { ears.stdin.write('stop\n') } catch {} return }   // Alt+A again while listening: that's it, wrap up
  stopWake(); asleep = false; stopSpeech()         // the session has the mic now; Alt+A also wakes it and cuts off any speech
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const w = d.workArea
  clearTimeout(homeTimer)
  broadcast('buddy:mode', 'fly')
  fly({ x: Math.round(w.x + w.width / 2 - 46), y: w.y + 18 }, 650).onArrive = () => broadcast('buddy:mode', 'listen')
  if (!bar || bar.isDestroyed()) {
    // the listening orb (askbar.html): no panel, no text, click-through, one layer under the mascot so it sits on top
    bar = new BrowserWindow({ width: ORB, height: ORB, frame: false, transparent: true, resizable: false, alwaysOnTop: true,
      skipTaskbar: true, show: false, hasShadow: false, focusable: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' } })
    bar.setAlwaysOnTop(true, 'pop-up-menu')
    bar.setIgnoreMouseEvents(true)
    bar.loadFile(path.join(__dirname, 'askbar.html'))
  }
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { if (!claude.isBusy()) close() }, 45000)     // nothing asked: go home
  bar.setPosition(Math.round(w.x + w.width / 2 - ORB / 2), w.y + 96)
  // the pop-swoosh plays first: listening mutes the speakers, so the mic starts just after it
  const shown = () => { bar.showInactive(); bar.webContents.send('ask:open'); setTimeout(listen, 230) }
  // Esc closes it from anywhere while it is up, even if another window has the keyboard
  if (!globalShortcut.isRegistered('Escape')) globalShortcut.register('Escape', () => { claude.stop(); close() })
  bar.webContents.isLoading() ? bar.webContents.once('did-finish-load', shown) : shown()
}

function close() {
  clearTimeout(hideTimer)
  stopListening()
  setTimeout(startWake, 1500)                      // back to waiting for "Hey Arrow"
  if (globalShortcut.isRegistered('Escape')) globalShortcut.unregister('Escape')
  if (bar && !bar.isDestroyed() && bar.isVisible()) {
    bar.webContents.send('ask:hide')
    setTimeout(() => bar && !bar.isDestroyed() && bar.hide(), 900)   // let the orb part into dots and shrink away
  }
  goHome()
}

function send(text) {
  text = String(text || '').trim(); if (!text) return
  clearTimeout(hideTimer)
  stopListening()
  if (bar && !bar.isDestroyed()) bar.webContents.send('ask:sent', text)
  if (/\b(faster|speed it up|quicker|hurry)\b/i.test(text)) claude.setSpeed('fast')
  else if (/\b(slower|slow down)\b/i.test(text)) claude.setSpeed('deliberate')
  broadcast('buddy:mode', 'think')
  // everyday commands run instantly on this PC; the rest go to Claude
  if (quick.plan(text) && bar && !bar.isDestroyed()) bar.hide()     // give the keyboard back to the window the command is for
  // typed requests use the same live executor, so routines, learning and corrections work typed too
  const l = quick.createLive(handle, liveOpts(handle))
  l.finish(text + ' then ').then(r => {
    if (r.leftover) { replyStart(); claude.ask(r.leftover, handle) }
    else if (!r.ran && !r.asked) handle({ type: 'done', text: 'Done.' })
  })
}

// events from quick (live or instant) or Claude -> the bar, the mascot, and going home afterwards
function handle(ev) {
  const to = toBar
  if (ev.type === 'tool') to('ask:status', label(ev))
  else if (ev.type === 'step') to('ask:status', ev.text)
  else if (ev.type === 'chunk') { to('ask:chunk', ev.text); replyChunk(ev.text) }
  else if (ev.type === 'done' || ev.type === 'error') {
    broadcast('buddy:mode', ev.type === 'done' ? 'done' : 'oops')
    to(ev.type === 'done' ? 'ask:done' : 'ask:error', ev.text)
    sayReply(ev.text)
    if (bar && !bar.isDestroyed()) bar.showInactive()
    goHome(1300)                                                         // thumbs-up first, then fly home
    clearTimeout(hideTimer)
    hideTimer = setTimeout(close, ev.type === 'done' ? 4500 : 8000)
  }
}
function toClaude(text) {
  clearTimeout(hideTimer)
  if (/\b(faster|speed it up|quicker|hurry)\b/i.test(text)) claude.setSpeed('fast')
  else if (/\b(slower|slow down)\b/i.test(text)) claude.setSpeed('deliberate')
  broadcast('buddy:mode', 'think')
  replyStart(); claude.ask(text, handle)
}

// short, human status lines: "Opening YouTube", "Pressing Ctrl+L", never a raw link or tool name
function niceName(x) {
  x = String(x || '').trim()
  const u = x.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\.[a-z.]+(?:\/|$)/i)
  if (u) x = { youtube: 'YouTube', google: 'Google', github: 'GitHub', mail: 'Gmail', chatgpt: 'ChatGPT', claude: 'Claude' }[u[1].toLowerCase()] || u[1]
  x = x.replace(/^spotify:search:.*/i, 'Spotify').replace(/:$/, '').replace(/\.exe$/i, '')
  return x.length > 28 ? x.slice(0, 26) + '…' : x.replace(/\b[a-z]/g, c => c.toUpperCase())
}
const niceKeys = k => String(k || '').split('+').map(p => p.length <= 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)).join('+')
function label({ name, input = {} }) {
  const who = niceName(input.match || input.target || '')
  const verb = { minimize: 'Minimizing', maximize: 'Maximizing', restore: 'Restoring', close: 'Closing', focus: 'Switching to' }[input.action] || 'Changing'
  return ({ window: `${verb} ${who}`, open: `Opening ${who}`, screenshot: 'Looking at your screen', click: 'Clicking',
    move: 'Pointing', type_text: 'Typing', key: `Pressing ${niceKeys(input.keys)}`, scroll: 'Scrolling', list_windows: 'Checking your windows',
    view_snip: 'Looking at your snip', Read: 'Checking my notes', Glob: 'Checking my notes' })[name] || 'Working on it'
}

function register(bc) {
  broadcast = bc
  const { app } = require('electron')
  routines.init(app.getPath('userData')); triggers.init(app.getPath('userData')); learn.init(app.getPath('userData')); claude.refreshKnowledge(learn.kdir())
  // the hands call before each action. With a target, the mascot flies there alongside the gliding cursor.
  claude.listen(a => {
    clearTimeout(homeTimer)
    if (Number.isFinite(a.x) && Number.isFinite(a.y)) {
      broadcast('buddy:mode', 'fly')
      const p = screen.screenToDipPoint({ x: a.x, y: a.y })
      fly(p, ({ deliberate: 700, balanced: 350, fast: 120 })[claude.state.speed] || 350)
        .onArrive = () => { perched = null; broadcast('buddy:mode', 'work') }   // from here it rides the real cursor
    } else broadcast('buddy:mode', 'work')
  })
  ipcMain.handle('ask:send', (_e, t) => { send(t); return true })
  ipcMain.handle('ask:stop', () => { claude.stop(); close(); return true })
  ipcMain.handle('ask:close', () => { close(); return true })
  ipcMain.handle('ask:typing', () => { stopListening(); return true })
  // Enter in the bar while dictating: tell ears to finish (it transcribes the last bit, then prints end)

  ipcMain.handle('ask:listen', () => { listen(); return true })
}

function setEnabled(on) {
  if (on) { startVoice(); setTimeout(() => claude.start(), 3000) }
  wakeOn = !!on; if (on) setTimeout(startWake, 2000); else stopWake()
  if (on) { if (!globalShortcut.isRegistered(HOTKEY) && !globalShortcut.register(HOTKEY, open)) console.log('[ask] could not register', HOTKEY) }
  else { globalShortcut.unregister(HOTKEY); close() }
}

// routines the user marked "at login" (e.g. "run daddy's home when I log in"), run once when the app starts
function runLoginRoutines() {
  for (const r of routines.list().filter(r => r.onLogin)) quick.runRoutine(r.name, notify, liveOpts(notify))
}

module.exports = { register, setEnabled, open, HOTKEY, perch: point, startWhisper, stopWhisper, runLoginRoutines }
