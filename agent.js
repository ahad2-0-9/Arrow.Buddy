// Snip & ask: Alt+Q freezes the screen under the cursor, you select a region (wobbly animated snip in
// snip.html), and a local vision model (Ollama, on this laptop) explains it. Answers stream back.
const { BrowserWindow, screen, desktopCapturer, globalShortcut, ipcMain, clipboard, nativeImage } = require('electron')
const path = require('path')
const { spawn } = require('child_process')
const fs = require('fs')

const OLLAMA = 'http://127.0.0.1:11434'
const MODEL = 'qwen3.5:9b'
const HOTKEY = 'Alt+Q'
// voice replies: the user's local Kokoro server (Kokoro-FastAPI, OpenAI-style), voice af_bella
const KOKORO = 'http://127.0.0.1:8880'
const KOKORO_START = path.join(require('os').homedir(), 'Desktop', 'Kokoro-FastAPI', 'kokoro.ps1')
const SYSTEM = [
  'You are Arrow Buddy, a friendly expert assistant living next to the user\'s mouse cursor on Windows.',
  'The user snipped part of their screen; the image is that snip. Answer about what is in it.',
  'Be brief by default: 2-4 short sentences or a few bullets that answer exactly what was asked.',
  'Only go long when the user asks for detail. Use `code` / ```code blocks``` for code.',
  'If text is too small or unclear, say what you can see and what you cannot.',
].join(' ')
const LOOK = 'The user snipped part of their screen; the image is that snip. Answer about what is in it. If text is unclear, say what you can and cannot read. Use ```code blocks``` for code.'
// who answers: your buddy, or a JARVIS- or EDITH-style AI assistant (each with its own Kokoro voice)
const PERSONAS = {
  buddy:  { voice: 'af_bella',  speed: 1.05, prompt: SYSTEM },
  jarvis: { voice: 'bm_george', speed: 1.0, prompt: [
    'You are JARVIS, a composed, impeccably polite British AI assistant with a dry, understated wit, living on the user’s Windows desktop.',
    'Address the user as "sir". Be crisp and efficient: 1-3 short sentences unless asked for detail. No filler.', LOOK].join(' ') },
  edith:  { voice: 'bf_emma',   speed: 1.08, prompt: [
    'You are EDITH, a sleek, confident tactical AI assistant: precise, cool and a little playful, living on the user’s Windows desktop.',
    'Address the user as "boss". Lead with the key fact, then at most 2 short sentences unless asked for detail.', LOOK].join(' ') },
}
let persona = 'buddy'

let shot = null                      // shot = { image: NativeImage, display }
let crop = null                      // PNG base64 of the selected region
let history = []                     // chat messages for follow-up questions
let aborter = null
let hooks = { getHead: () => null, overlayFor: () => null }

// ---------- the local model ----------
async function ollamaUp() {
  try { const r = await fetch(OLLAMA + '/api/version', { signal: AbortSignal.timeout(1500) }); return r.ok } catch { return false }
}
async function ensureOllama() {
  if (await ollamaUp()) return true
  const exe = [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'), 'ollama'].find(p => p === 'ollama' || fs.existsSync(p))
  try { spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref() } catch { return false }
  for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 500)); if (await ollamaUp()) return true }
  return false
}
// ---------- the voice ----------
let kokoroStarting = null
async function kokoroUp() {
  try { const r = await fetch(KOKORO + '/v1/models', { signal: AbortSignal.timeout(1200) }); return r.ok } catch { return false }
}
function ensureKokoro() {
  if (kokoroStarting) return kokoroStarting
  kokoroStarting = (async () => {
    if (await kokoroUp()) return true
    if (!fs.existsSync(KOKORO_START)) return false
    // give it a real place to write its log: with no output at all, Kokoro's Python server quits on start
    const log = fs.openSync(path.join(require('os').tmpdir(), 'arrow-buddy-kokoro.log'), 'w')
    // a hidden console (not a detached one): PowerShell can't run the script with no console at all
    spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', KOKORO_START],
      { detached: false, stdio: ['ignore', log, log], windowsHide: true }).unref()
    for (let i = 0; i < 90; i++) { await new Promise(r => setTimeout(r, 1000)); if (await kokoroUp()) return true }
    return false
  })().finally(() => { setTimeout(() => { kokoroStarting = null }, 1000) })
  return kokoroStarting
}
/** text → mp3 (base64), or null if the voice server isn't available */
let speakAborter = new AbortController()
async function speak(text) {
  text = String(text || '').trim().slice(0, 800); if (!text) return null
  if (!(await ensureKokoro())) return null
  try {
    const signal = AbortSignal.any([speakAborter.signal, AbortSignal.timeout(20000)])   // cancelled, or too slow
    const r = await fetch(KOKORO + '/v1/audio/speech', { method: 'POST', headers: { 'content-type': 'application/json' }, signal,
      body: JSON.stringify({ model: 'kokoro', input: text, voice: PERSONAS[persona].voice, response_format: 'mp3', speed: PERSONAS[persona].speed }) })
    if (!r.ok) return null
    return Buffer.from(await r.arrayBuffer()).toString('base64')
  } catch { return null }
}

/** stop the voice server (the Kokoro-FastAPI processes), so nothing keeps running while the AI helper is off */
function stopKokoro() {
  kokoroStarting = null
  const ps = "Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -match 'Kokoro-FastAPI|kokoro\\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
  try { spawn('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true, stdio: 'ignore' }) } catch {}
}
/** take the vision model off the GPU right away */
function unloadModel() {
  warmed = false
  fetch(OLLAMA + '/api/generate', { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }).catch(() => {})
}

// ---------- the AI helper switch ----------
// Off (the default): no hotkey, no model on the GPU, no voice server. On: Alt+Q works, model + voice are loaded.
let enabled = false
function setEnabled(on) {
  on = !!on
  if (on === enabled) return enabled
  enabled = on
  if (on) {
    if (!globalShortcut.register(HOTKEY, startSnip)) console.log('[agent] could not register', HOTKEY)
    warm(); ensureKokoro()
  } else {
    globalShortcut.unregister(HOTKEY)
    endSnip(); aborter?.abort(); speakAborter.abort(); speakAborter = new AbortController()
    unloadModel(); stopKokoro()
  }
  return enabled
}

/** get the model fully ready ahead of the first question: loading the weights alone isn't enough, the first
 *  image it sees costs ~25 s more, so it looks at a tiny blank image once. Kept loaded while the helper is on. */
let warmed = false, warming = null
async function warm() {
  if (warmed && (await modelLoaded())) return
  if (warming) return warming
  warming = (async () => {
    if (!(await ensureOllama())) return
    const dot = nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4, 255), { width: 64, height: 64 }).toPNG().toString('base64')
    try {
      await fetch(OLLAMA + '/api/chat', { method: 'POST', body: JSON.stringify({ model: MODEL, stream: false, think: false, keep_alive: -1,
        options: { num_ctx: 4096, num_predict: 1 }, messages: [{ role: 'user', content: 'hi', images: [dot] }] }) })
      warmed = true
    } catch {}
  })().finally(() => { warming = null })
  return warming
}
async function modelLoaded() {
  try { const r = await fetch(OLLAMA + '/api/ps', { signal: AbortSignal.timeout(1500) }); return (await r.json()).models?.some(m => m.name === MODEL || m.model === MODEL) } catch { return false }
}

async function ask(question, send) {
  aborter?.abort(); aborter = new AbortController()
  if (!(await ensureOllama())) { send('agent:error', 'The local AI (Ollama) is not running and could not be started.'); return }
  const first = history.length === 0
  history.push({ role: 'user', content: question, ...(first && crop ? { images: [crop] } : {}) })
  let answer = ''
  try {
    const res = await fetch(OLLAMA + '/api/chat', {
      method: 'POST', signal: aborter.signal,
      body: JSON.stringify({ model: MODEL, stream: true, think: false, keep_alive: -1, options: { num_ctx: 4096, temperature: 0.3, num_predict: /detail|explain|step|full|everything/i.test(question) ? 900 : 350 },
        messages: [{ role: 'system', content: PERSONAS[persona].prompt }, ...history] }),
    })
    if (!res.ok) throw new Error(`Ollama said ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = ''
    for (;;) {
      const { done, value } = await reader.read(); if (done) break
      buf += dec.decode(value, { stream: true })
      let nl
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1)
        if (!line) continue
        const j = JSON.parse(line)
        if (j.error) throw new Error(j.error)
        const t = j.message?.content || ''
        if (t) { answer += t; send('agent:chunk', t) }
      }
    }
    history.push({ role: 'assistant', content: answer })
    send('agent:done', answer)
  } catch (e) {
    if (e.name === 'AbortError') return
    history.pop()
    send('agent:error', String(e.message || e))
  }
}

// ---------- snipping ----------
// No extra window: the snip is drawn by the buddy's own transparent overlay on that screen. During a snip that
// overlay stops letting clicks through and takes the keyboard; afterwards it goes back to click-through.
let active = null                    // the overlay window currently snipping
async function startSnip() {
  if (!enabled) return
  if (active && !active.isDestroyed()) { active.focus(); return }
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const win = hooks.overlayFor(display)
  if (!win || win.isDestroyed()) return
  warm(); ensureKokoro()
  // 1) the overlay hides the live buddy, 2) we capture the screen (so nothing of ours is in the picture),
  // 3) the overlay starts catching the mouse and dims the live screen
  win.webContents.send('snip:prepare')
  await new Promise(r => setTimeout(r, 250))          // let the buddy finish fading out
  const { width, height } = display.size, sf = display.scaleFactor
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * sf), height: Math.round(height * sf) } })
  const src = sources.find(s => String(s.display_id) === String(display.id)) || sources[0]
  if (!src) { win.webContents.send('snip:end'); return }
  shot = { image: src.thumbnail, display }; crop = null; history = []
  active = win
  win.setIgnoreMouseEvents(false)
  win.setFocusable(true); win.focus(); win.webContents.focus()
  win.webContents.send('snip:start', { hotkey: HOTKEY, model: MODEL })
}
function endSnip() {
  aborter?.abort()
  const win = active; active = null; shot = null
  if (!win || win.isDestroyed()) return
  win.webContents.send('snip:end')
  win.setIgnoreMouseEvents(true)                 // clicks pass through again
  win.setFocusable(false); win.blur()
}

function register(getHead, overlayFor) {
  hooks = { getHead, overlayFor }
  ipcMain.handle('snip:head', () => getHead())
  ipcMain.handle('snip:select', (_e, r) => {
    if (!shot) return false
    const sf = shot.image.getSize().width / shot.display.bounds.width
    const rect = { x: Math.round(r.x * sf), y: Math.round(r.y * sf), width: Math.max(1, Math.round(r.w * sf)), height: Math.max(1, Math.round(r.h * sf)) }
    let img = shot.image.crop(rect)
    // keep the model fast: cap the long side at 1024 px (still sharp enough to read text)
    const { width, height } = img.getSize(), k = Math.min(1, 1024 / Math.max(width, height))
    if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' })
    crop = img.toPNG().toString('base64'); history = []
    return true
  })
  ipcMain.handle('snip:ask', (e, q) => { ask(String(q || '').slice(0, 2000), (ch, d) => !e.sender.isDestroyed() && e.sender.send(ch, d)); return true })
  ipcMain.handle('snip:stop', () => { aborter?.abort(); return true })
  ipcMain.handle('snip:copyImage', () => { if (crop) clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(crop, 'base64'))); return !!crop })
  ipcMain.handle('snip:copyText', (_e, t) => { clipboard.writeText(String(t || '')); return true })
  ipcMain.handle('snip:close', () => { endSnip(); return true })
  ipcMain.handle('snip:speak', (_e, t) => speak(t))
  ipcMain.handle('snip:persona', (_e, p) => { persona = PERSONAS[p] ? p : 'buddy'; return persona })
  ipcMain.handle('snip:speakCancel', () => { speakAborter.abort(); speakAborter = new AbortController(); return true })
  ipcMain.handle('agent:status', async () => ({ up: await ollamaUp(), model: MODEL, hotkey: HOTKEY }))
}

module.exports = { register, startSnip, setEnabled, isEnabled: () => enabled, HOTKEY, unregister: () => globalShortcut.unregisterAll() }
