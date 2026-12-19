// Arrow Buddy — a transparent, click-through overlay per display; the head hangs beside the cursor.
const { app, BrowserWindow, screen, Tray, Menu, nativeImage, ipcMain, shell } = require('electron')
const path = require('path')
const agent = require('./agent')
const ask = require('./ask')
const claude = require('./claude')
const converter = require('./converter')
const { dialog, globalShortcut } = require('electron')

// ---------- the file converter window ----------
let convertWin = null
const CONVERT_HOTKEY = 'Alt+Shift+Q'
function openConverter(file) {
  if (convertWin && !convertWin.isDestroyed()) { convertWin.show(); convertWin.focus(); if (file) convertWin.webContents.send('convert:file', file); return }
  convertWin = new BrowserWindow({
    width: 560, height: 560, minWidth: 460, minHeight: 480, title: 'Convert a file — Arrow Buddy', backgroundColor: '#141a2e',
    autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  })
  convertWin.removeMenu(); convertWin.loadFile('convert.html')
  if (file) convertWin.webContents.once('did-finish-load', () => convertWin.webContents.send('convert:file', file))
  convertWin.on('closed', () => { convertWin = null })
}
ipcMain.handle('convert:pick', async e => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Choose a file to convert', properties: ['openFile'] })
  return r.canceled ? null : r.filePaths[0]
})
ipcMain.handle('convert:probe', (_e, p) => converter.probe(String(p)))
ipcMain.handle('convert:run', async (e, p, to, opts) => {
  try { return { ok: true, out: await converter.convert(String(p), String(to), opts || {}, v => !e.sender.isDestroyed() && e.sender.send('convert:progress', v)) } }
  catch (err) { return { ok: false, error: String(err.message || err).slice(0, 300) } }
})
ipcMain.handle('convert:show', (_e, p) => { shell.showItemInFolder(String(p)); return true })
ipcMain.handle('convert:open', (_e, p) => shell.openPath(String(p)))
const fs = require('fs')

app.setName('Arrow Buddy')
app.setAppUserModelId('ArrowBuddy')
if (!app.requestSingleInstanceLock()) app.quit()

// The app used to be called Cursor Buddy: bring its settings, heads and saved choices over once
try {
  const oldDir = path.join(app.getPath('appData'), 'Cursor Buddy'), newDir = app.getPath('userData')
  if (fs.existsSync(oldDir) && !fs.existsSync(path.join(newDir, 'settings.json'))) {
    fs.mkdirSync(newDir, { recursive: true })
    for (const f of ['settings.json', 'heads.json', 'Local Storage'])
      if (fs.existsSync(path.join(oldDir, f))) fs.cpSync(path.join(oldDir, f), path.join(newDir, f), { recursive: true })
  }
} catch {}

// Never pause drawing: Windows reports the overlay as "occluded" while a screenshot/snip overlay,
// the Start menu or a full-screen app is up, and Chromium would otherwise freeze the frame there.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-background-timer-throttling')

const SETTINGS = path.join(app.getPath('userData'), 'settings.json')
const SIZES = { Tiny: 12, Small: 14, Medium: 18, Large: 24, Huge: 32 }
let settings = { size: 'Medium', paused: false, ai: false }   // ai: the local AI helper (Alt+Q snip), off by default
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS, 'utf8')) } } catch {}
const save = () => fs.writeFileSync(SETTINGS, JSON.stringify(settings))

// ---------- head collection (heads.json in the user's app data) ----------
// { activeId, heads: [{ id, name, preset, spec, character, top, drawn? }] }  (drawn = hand-drawn SVG head, see drawn.js)
const HEADS = path.join(app.getPath('userData'), 'heads.json')
let store = null
const saveStore = () => fs.writeFileSync(HEADS, JSON.stringify(store, null, 1))
const activeHead = () => store.heads.find(h => h.id === store.activeId) || store.heads[0]
async function loadStore() {
  try { store = JSON.parse(fs.readFileSync(HEADS, 'utf8').replace(/^﻿/, '')) } catch { store = null }
  // heads.js is an ES module shared with the Head Maker page; load its source as a module here
  const src = fs.readFileSync(path.join(__dirname, 'heads.js'), 'utf8')
  const { PRESETS, buildHead } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(src))
  const fresh = !store?.heads?.length
  if (fresh) {
    // first run: fluffy cloud is active, so a fresh download starts as a cloud
    store = { activeId: 'cloud', heads: [], removed: [] }
    // this machine already had "My Head" running: keep it as the active one
    if (fs.existsSync(path.join(__dirname, 'character.js'))) store.activeId = 'my-head'
  }
  store.removed ||= []
  // presets always follow the current app's design (editing a preset saves a copy, so nothing is lost)
  store.heads = store.heads.map(h => {
    const p = h.preset && PRESETS.find(x => x.id === h.id)
    if (p) return p.drawn || p.model ? { ...h, spec: p.spec, drawn: p.drawn, model: p.model, top: p.top, scale: h.scale ?? p.scale, character: null }
                   : { ...h, spec: p.spec, drawn: undefined, ...buildHead(p.spec, h.name) }
    // the LEGO head shape was removed: turn any saved LEGO head into a normal round head
    if (h.spec?.shape === 'block') { const spec = { ...h.spec, shape: 'round' }; return { ...h, spec, ...buildHead(spec, h.name) } }
    // heads saved before personalities existed: give a matching one by look
    if (h.spec && !h.spec.personality && !h.drawn && !h.model) {
      const s = h.spec
      h.spec = { ...s, personality: s.hat === 'bandana' ? 'rocker' : s.hat === 'cowl' ? 'batman' : s.pattern === 'web' ? 'spider' : s.shape === 'cloud' ? 'cloud' : s.prop === 'laptop' ? 'claude' : 'buddy' }
    }
    return h
  })
  // add presets the collection doesn't have yet (new ones arrive with app updates), unless deleted
  for (const p of PRESETS) {
    if (p.id === 'my-head' && !fs.existsSync(path.join(__dirname, 'character.js'))) continue
    if (store.heads.some(h => h.id === p.id) || store.removed.includes(p.id)) continue
    store.heads.push(p.drawn || p.model ? { ...p, character: null } : { ...p, ...buildHead(p.spec, p.name) })
  }
  saveStore()
}
const headPayload = () => {
  const h = activeHead()
  return { id: h.id, name: h.name, character: h.character, drawn: h.drawn, model: h.model, top: h.top, scale: h.scale || 1, personality: h.spec?.personality || 'buddy' }
}
function headsChanged() {
  saveStore()
  broadcast('head', headPayload())
  if (maker && !maker.isDestroyed()) maker.webContents.send('heads', store)
  tray?.setContextMenu(buildMenu())
}

// ---------- the Head Maker window ----------
let maker = null
function openMaker() {
  if (maker && !maker.isDestroyed()) { if (maker.isMinimized()) maker.restore(); maker.show(); maker.focus(); return }
  maker = new BrowserWindow({
    width: 1080, height: 720, minWidth: 900, minHeight: 600, title: 'Head Maker — Arrow Buddy',
    backgroundColor: '#0f1116', autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  })
  maker.removeMenu()
  maker.loadFile('maker.html')
  maker.webContents.on('console-message', e => { if (e.level === 'error') console.log('[maker]', String(e.message).slice(0, 300)) })
  maker.on('closed', () => { maker = null })
}

ipcMain.handle('heads:get', () => store)
// sizes: overall (px) and per head (multiplier)
function sizeChanged() { if (maker && !maker.isDestroyed()) maker.webContents.send('size', basePx()) }
ipcMain.handle('size:get', () => basePx())
// the AI helper switch (Head Maker header + tray): ONLY the local model behind Alt+Q snip. On = Ollama + model loaded,
// off = nothing local running. The Claude voice helper (Alt+A, "Hey Arrow") is separate and always on.
function setAi(on) {
  settings.ai = agent.setEnabled(!!on); save()
  tray?.setContextMenu(buildMenu())
  if (maker && !maker.isDestroyed()) maker.webContents.send('ai', settings.ai)
  return settings.ai
}
ipcMain.handle('ai:get', () => !!settings.ai)
ipcMain.handle('ai:set', (_e, on) => setAi(on))
ipcMain.handle('size:set', (_e, px) => {
  px = Math.round(Math.max(10, Math.min(48, +px || 18)))
  settings.px = px; save(); broadcast('settings', currentSettings()); tray?.setContextMenu(buildMenu()); return px
})
ipcMain.handle('heads:scale', (_e, id, k) => {
  const h = store.heads.find(x => x.id === id); if (!h) return false
  h.scale = Math.max(0.6, Math.min(2, +k || 1)); headsChanged(); return true
})
ipcMain.handle('heads:save', (_e, head) => {
  if (!head || typeof head.id !== 'string' || (!head.character && !head.drawn && !head.model)) return false
  const clean = { id: head.id.slice(0, 64), name: String(head.name || 'Head').slice(0, 40), preset: false,
    spec: head.spec, character: head.character || null, drawn: typeof head.drawn === 'string' ? head.drawn : undefined, model: typeof head.model === 'string' ? head.model : undefined, top: +head.top || 0.6 }
  const i = store.heads.findIndex(h => h.id === clean.id)
  if (i >= 0) store.heads[i] = { ...clean, preset: store.heads[i].preset, scale: store.heads[i].scale }
  else store.heads.push(clean)
  if (head.activate) store.activeId = clean.id
  headsChanged(); return true
})
ipcMain.handle('heads:rename', (_e, id, name) => {
  const h = store.heads.find(x => x.id === id); if (!h) return false
  h.name = String(name || h.name).slice(0, 40); h.character = { ...h.character, name: h.name }
  headsChanged(); return true
})
ipcMain.handle('heads:delete', (_e, id) => {
  if (store.heads.length <= 1) return false
  if (store.heads.find(h => h.id === id)?.preset) store.removed = [...new Set([...(store.removed || []), id])]  // don't re-add it
  store.heads = store.heads.filter(h => h.id !== id)
  if (store.activeId === id) store.activeId = store.heads[0].id
  headsChanged(); return true
})
ipcMain.handle('heads:activate', (_e, id) => {
  if (!store.heads.some(h => h.id === id)) return false
  store.activeId = id; headsChanged(); return true
})

let overlays = []   // { win, bounds }
let tray = null

function createOverlay(display) {
  const b = display.bounds
  const win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, frame: false, resizable: false, movable: false,
    focusable: false, skipTaskbar: true, hasShadow: false, show: false,
    alwaysOnTop: true, fullscreenable: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, contextIsolation: true, sandbox: true,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)                     // clicks pass straight through
  win.setVisibleOnAllWorkspaces(true)
  win.loadFile('overlay.html')
  win.once('ready-to-show', () => win.showInactive())
  // if Windows ever hides/minimises it (e.g. "show desktop"), bring it straight back
  win.on('hide', () => setTimeout(() => !win.isDestroyed() && win.showInactive(), 50))
  win.on('minimize', () => setTimeout(() => !win.isDestroyed() && (win.restore(), win.showInactive()), 50))
  win.webContents.on('did-finish-load', () => {
    win.webContents.send('head', headPayload())
    win.webContents.send('settings', currentSettings())
  })
  win.webContents.on('console-message', e => { if (e.level === 'error' || e.level === 'warning') console.log('[overlay]', String(e.message).slice(0, 300)) })
  const w = display.workArea
  // the visible area (screen minus taskbar), in the overlay's own coordinates
  const work = { x: w.x - b.x, y: w.y - b.y, w: w.width, h: w.height }
  return { win, bounds: b, work }
}

// Something else topmost (taskbar, snipping tool) can end up above us: put the overlay back on top.
function raise(o) {
  if (o.win.isDestroyed()) return
  o.win.setAlwaysOnTop(true, 'screen-saver')
  o.win.moveTop()
}

// overall size: an exact px size from the Head Maker slider wins over the tray's named sizes
const basePx = () => settings.px || SIZES[settings.size] || 18
const currentSettings = () => ({ head: basePx(), paused: settings.paused })

function rebuildOverlays() {
  overlays.forEach(o => o.win.destroy())
  overlays = screen.getAllDisplays().map(createOverlay)
}

function broadcast(channel, data) { overlays.forEach(o => !o.win.isDestroyed() && o.win.webContents.send(channel, data)) }

// cursor feed: ~120 Hz, in each overlay's own coordinates (null when the cursor is on another display)
let lastPt = { x: NaN, y: NaN }, lastRaise = 0
function pumpCursor() {
  const p = ask.perch() || screen.getCursorScreenPoint()   // while you talk to it, the mascot perches top center
  const moved = p.x !== lastPt.x || p.y !== lastPt.y
  lastPt = p
  let onTaskbar = false
  for (const o of overlays) {
    if (o.win.isDestroyed()) continue
    const b = o.bounds, w = o.work, rx = p.x - b.x, ry = p.y - b.y
    const inside = rx >= 0 && rx < b.width && ry >= 0 && ry < b.height
    o.win.webContents.send('cursor', inside ? { x: rx, y: ry, moved, work: w } : null)
    if (inside && (rx < w.x || ry < w.y || rx >= w.x + w.w || ry >= w.y + w.h)) onTaskbar = true
  }
  // over the taskbar: re-raise often (clicking it lifts the taskbar above us); otherwise once a second
  const now = Date.now()
  if (now - lastRaise > (onTaskbar ? 250 : 1000)) { overlays.forEach(raise); lastRaise = now }
}

function trayIcon() {
  return nativeImage.createFromPath(path.join(__dirname, 'icon.png'))
}

// Start with Windows = a shortcut in the user's Startup folder (easy to see and remove)
const STARTUP_LNK = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Arrow Buddy.lnk')
const startsWithWindows = () => fs.existsSync(STARTUP_LNK)
function setStartWithWindows(on) {
  if (on) {
    shell.writeShortcutLink(STARTUP_LNK, 'create', {
      target: process.execPath, args: `"${app.getAppPath()}" --login`, cwd: app.getAppPath(),
      description: 'Arrow Buddy — a head that hangs beside your cursor',
    })
  } else if (startsWithWindows()) fs.unlinkSync(STARTUP_LNK)
}

function buildMenu() {
  return Menu.buildFromTemplate([
    { label: `Ask buddy to do something  (${ask.HOTKEY})`, click: () => ask.open() },
    { label: 'AI helper (local model)', type: 'checkbox', checked: !!settings.ai, click: m => setAi(m.checked) },
    { label: `Snip & ask  (${agent.HOTKEY})`, enabled: !!settings.ai, click: () => agent.startSnip() },
    { label: 'Action speed', submenu: [['deliberate', 'Deliberate'], ['balanced', 'Balanced'], ['fast', 'Fast']].map(([s, l]) =>
      ({ label: l, type: 'radio', checked: claude.state.speed === s, click: () => { claude.setSpeed(s); settings.speed = s; save() } })) },
    { label: `Convert a file…  (${CONVERT_HOTKEY})`, click: () => openConverter() },
    { type: 'separator' },
    { label: 'Open Head Maker…', click: openMaker },
    { label: 'Switch head', submenu: store.heads.map(h => ({
      label: h.name, type: 'radio', checked: h.id === store.activeId,
      click: () => { store.activeId = h.id; headsChanged() },
    })) },
    { type: 'separator' },
    { label: settings.paused ? 'Show buddy' : 'Hide buddy', click: () => { settings.paused = !settings.paused; save(); broadcast('settings', currentSettings()); tray.setContextMenu(buildMenu()) } },
    { label: 'Size', submenu: Object.keys(SIZES).map(name => ({
      label: `${name} (${SIZES[name]}px)`, type: 'radio', checked: !settings.px && settings.size === name,
      click: () => { settings.size = name; settings.px = null; save(); broadcast('settings', currentSettings()); sizeChanged() },
    })) },
    { label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(),
      click: item => { setStartWithWindows(item.checked); tray.setContextMenu(buildMenu()) } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ])
}

// launching again (Start menu / shortcut / "Head Maker" shortcut) opens the Head Maker
app.on('second-instance', () => app.isReady() && store && openMaker())

app.whenReady().then(async () => {
  await loadStore()
  rebuildOverlays()
  setInterval(pumpCursor, 8)
  screen.on('display-added', rebuildOverlays)
  screen.on('display-removed', rebuildOverlays)
  screen.on('display-metrics-changed', rebuildOverlays)

  tray = new Tray(trayIcon())
  tray.setToolTip('Arrow Buddy')
  tray.setContextMenu(buildMenu())
  tray.on('double-click', openMaker)
  // Alt+Q snip & ask (local AI), drawn in the buddy overlay of the screen under the cursor
  agent.register(headPayload, d => overlays.find(o => o.bounds.x === d.bounds.x && o.bounds.y === d.bounds.y)?.win)
  delete settings.brain   // always Haiku now
  if (settings.speed) claude.setSpeed(settings.speed)
  ask.register(broadcast)
  // the Claude voice helper is always on; the local AI helper (Alt+Q) starts OFF every launch: flip it on when needed
  settings.ai = false
  agent.setEnabled(false)
  ask.setEnabled(true); ask.startWhisper()   // warm up the ears at login so the first command is quick
  // started with Windows (not a manual restart): run the "at login" routines once things have settled
  if (startsWithWindows()) setStartWithWindows(true)   // keep the shortcut current (it passes --login)
  if (process.argv.includes('--login')) setTimeout(() => ask.runLoginRoutines(), 4000)
  globalShortcut.register(CONVERT_HOTKEY, () => openConverter())
  if (process.argv.includes('--maker')) openMaker()
})

ipcMain.on('log', (_e, msg) => console.log('[overlay]', msg))
app.on('window-all-closed', e => e.preventDefault())
app.on('will-quit', () => { agent.unregister(); claude.stop(); ask.stopWhisper() })
