// Snip & ask (the "AI helper"): Alt+Q freezes the screen under the cursor, you select a region, and a LOCAL vision
// model (Ollama, on this laptop) explains it. Answers stream back. It is separate from the Claude voice helper
// (Alt+A, always on): this switch only loads and unloads the local model.
const { BrowserWindow, screen, desktopCapturer, globalShortcut, ipcMain, clipboard, nativeImage } = require('electron')
const path = require('path'), fs = require('fs'), { spawn, execFile } = require('child_process')

const OLLAMA = 'http://127.0.0.1:11434'
const MODEL = 'qwen3.5:9b'
const HOTKEY = 'Alt+Q'
// who answers: your buddy, or a JARVIS- or EDITH-style assistant
const PERSONAS = {
  buddy: '',
  jarvis: 'Reply as JARVIS: a composed, impeccably polite British AI with a dry wit. Call the user "sir". 1-3 crisp sentences.',
  edith: 'Reply as EDITH: a sleek, confident tactical AI, precise and a little playful. Call the user "boss". Lead with the key fact.',
}
let persona = 'buddy'

let shot = null                      // shot = { image: NativeImage, display }
let crop = null                      // PNG base64 of the selected region
let fresh = false                    // a new snip Claude has not seen yet
let history = []                     // chat messages for follow-up questions about one snip
let aborter = null, startedOllama = false
let hooks = { getHead: () => null, overlayFor: () => null }

async function speak() { return null }

// ---------- the local model ----------
async function ollamaUp() {
  try { const r = await fetch(OLLAMA + '/api/version', { signal: AbortSignal.timeout(1500) }); return r.ok } catch { return false }
}
async function ensureOllama() {
  if (await ollamaUp()) return true
  const exe = [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'), 'ollama'].find(p => p === 'ollama' || fs.existsSync(p))
  try { spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); startedOllama = true } catch { return false }
  for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 500)); if (await ollamaUp()) return true }
  return false
}
/** switch on: start Ollama and load the model on the GPU now, so the first snip answers fast */
async function warmModel() {
  if (!(await ensureOllama()) || !enabled) return
  fetch(OLLAMA + '/api/generate', { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: -1 }) }).catch(() => {})
}
/** switch off: take the model off the GPU and stop the Ollama server, so nothing local keeps running */
async function unloadModel() {
  aborter?.abort(); aborter = null; history = []
  try { await fetch(OLLAMA + '/api/generate', { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }) } catch {}
  execFile('taskkill', ['/im', 'ollama.exe', '/f'], { windowsHide: true }, () => {})
  startedOllama = false
}

// ---------- the AI helper switch ----------
// Off (the default): no hotkey and no Claude session. On: Alt+Q works and Claude Code waits in the background.
let enabled = false
function setEnabled(on) {
  on = !!on
  if (on === enabled) return enabled
  enabled = on
  if (on) {
    if (!globalShortcut.register(HOTKEY, startSnip)) console.log('[agent] could not register', HOTKEY)
    warmModel()
  } else {
    globalShortcut.unregister(HOTKEY)
    endSnip(); unloadModel()
  }
  return enabled
}

async function ask(question, send) {
  aborter?.abort(); aborter = new AbortController()
  if (!(await ensureOllama())) { send('agent:error', 'The local AI (Ollama) is not running and could not be started.'); return }
  if (fresh) { history = []; fresh = false }
  const first = history.length === 0
  history.push({ role: 'user', content: question, ...(first && crop ? { images: [crop] } : {}) })
  let answer = ''
  try {
    const res = await fetch(OLLAMA + '/api/chat', {
      method: 'POST', signal: aborter.signal,
      body: JSON.stringify({ model: MODEL, stream: true, think: false, keep_alive: -1, options: { num_ctx: 4096, temperature: 0.3, num_predict: /detail|explain|step|full|everything/i.test(question) ? 900 : 350 },
        messages: [{ role: 'system', content: 'You explain what is in a screenshot the user snipped. Be clear and brief. ' + (PERSONAS[persona] || '') }, ...history] }),
    })
    if (!res.ok) throw new Error(`Ollama said ${res.status}: ${(await res.text()).slice(0, 200)}`)
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = ''
    for (;;) {
      const { done, value } = await reader.read(); if (done) break
      buf += dec.decode(value, { stream: true })
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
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
  // 1) the overlay hides the live buddy, 2) we capture the screen (so nothing of ours is in the picture),
  // 3) the overlay starts catching the mouse and dims the live screen
  win.webContents.send('snip:prepare')
  await new Promise(r => setTimeout(r, 250))          // let the buddy finish fading out
  const { width, height } = display.size, sf = display.scaleFactor
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(width * sf), height: Math.round(height * sf) } })
  const src = sources.find(s => String(s.display_id) === String(display.id)) || sources[0]
  if (!src) { win.webContents.send('snip:end'); return }
  shot = { image: src.thumbnail, display }; crop = null
  active = win
  win.setIgnoreMouseEvents(false)
  win.setFocusable(true); win.focus(); win.webContents.focus()
  win.webContents.send('snip:start', { hotkey: HOTKEY, model: MODEL })
}
function endSnip() {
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
    crop = img.toPNG().toString('base64'); fresh = true
    return true
  })
  ipcMain.handle('snip:ask', (e, q) => { ask(String(q || '').slice(0, 2000), (ch, d) => !e.sender.isDestroyed() && e.sender.send(ch, d)); return true })
  ipcMain.handle('snip:stop', () => { aborter?.abort(); return true })
  ipcMain.handle('snip:copyImage', () => { if (crop) clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(crop, 'base64'))); return !!crop })
  ipcMain.handle('snip:copyText', (_e, t) => { clipboard.writeText(String(t || '')); return true })
  ipcMain.handle('snip:close', () => { endSnip(); return true })
  ipcMain.handle('snip:speak', (_e, t) => speak(t))
  ipcMain.handle('snip:persona', (_e, p) => { persona = p in PERSONAS ? p : 'buddy'; return persona })
  ipcMain.handle('snip:speakCancel', () => true)
  ipcMain.handle('agent:status', async () => ({ up: true, model: MODEL, hotkey: HOTKEY }))
}

module.exports = { register, startSnip, setEnabled, isEnabled: () => enabled, HOTKEY, unregister: () => globalShortcut.unregisterAll() }
