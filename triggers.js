// Trigger words: say one and it runs straight away. Windows' own recognizer spots these exact phrases about 0.2 s
// after you finish them, without waiting for Whisper. Three sources, all merged:
//   1. DEFAULTS below: hard-coded. Add a line here for anything you want built in.
//   2. <userData>/triggers.json: your own, e.g. { "work mode": "open chrome then open spotify" }. No code change needed.
//   3. Every routine you taught ("when I say daddy's home ..."): its name becomes a trigger word.
// The value is a normal command, run by the instant executor (quick.js), so anything you could say works there.
// Keep phrases two or more words: single words fire too easily on ordinary talk.
const fs = require('fs'), path = require('path')
const routines = require('./routines')

const DEFAULTS = {
  'open spotify': 'open spotify',
  'open chrome': 'open chrome',
  'open youtube': 'open youtube',
  'open notepad': 'open notepad',
  'open whatsapp': 'open whatsapp',
  'open calculator': 'open calculator',
  'open settings': 'open settings',
  'open file explorer': 'open file explorer',
  'minimize everything': 'minimize everything',
  'show desktop': 'show desktop',
  'volume up': 'volume up',
  'volume down': 'volume down',
  'next song': 'next song',
  'previous song': 'previous song',
  'pause the music': 'pause the music',
  'new tab': 'new tab',
  'close tab': 'close tab',
}

let dir = null
const norm = t => String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()
function init(userData) {
  dir = userData
  const f = path.join(dir, 'triggers.json')
  if (!fs.existsSync(f)) try { fs.writeFileSync(f, JSON.stringify({ 'work mode': 'open chrome then open spotify' }, null, 2)) } catch {}
}
function own() { try { return JSON.parse(fs.readFileSync(path.join(dir, 'triggers.json'), 'utf8')) } catch { return {} } }

/** phrase -> { cmd } or { routine } */
function all() {
  const m = new Map()
  for (const [k, v] of Object.entries(DEFAULTS)) m.set(norm(k), { cmd: v })
  for (const [k, v] of Object.entries(own())) if (norm(k).length >= 3) m.set(norm(k), { cmd: String(v) })
  for (const r of routines.list()) if (norm(r.name).length >= 3) m.set(norm(r.name), { routine: r.name })
  return m
}
/** write the phrase list for ears.exe; returns its path */
function file() {
  const f = path.join(dir, 'trigger-words.txt')
  try { fs.writeFileSync(f, [...all().keys()].join('\n')) } catch {}
  return f
}
const lookup = phrase => all().get(norm(phrase)) || null

module.exports = { init, file, lookup, norm, DEFAULTS }
