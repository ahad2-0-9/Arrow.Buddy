// Voice-taught routines ("macros"): name -> list of spoken clauses, kept in routines.json.
const fs = require('fs')
const os = require('os')
const path = require('path')

let file = null, data = null
const norm = s => String(s || '').toLowerCase().replace(/['\u2019`]/g, '').replace(/[^a-z0-9\u00c0-\uffff\s]+/g, ' ').replace(/\s+/g, ' ').trim()

function load() {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); data = j && j.routines && typeof j.routines === 'object' ? j.routines : {} } catch { data = {} }
}
function flush() {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify({ routines: data }, null, 2))
  fs.renameSync(tmp, file)
}
function init(dir) {
  file = path.join(dir, 'routines.json'); load()
  if (!fs.existsSync(file)) flush()
}
function ensure() {
  if (file) return
  file = path.join(process.env.APPDATA ? path.join(process.env.APPDATA, 'Arrow Buddy') : path.join(os.tmpdir(), 'arrow-buddy-test'), 'routines.json'); load()
}
const list = () => { ensure(); return Object.values(data) }
const get = name => { ensure(); return data[norm(name)] || null }
function save(name, steps, extra) {
  ensure()
  const old = data[norm(name)]
  const r = Object.assign({ name: String(name).trim(), steps: steps.slice(), createdAt: Date.now() }, extra || {})
  if (old && old.onLogin && !extra) r.onLogin = true    // re-teaching keeps the login flag
  data[norm(name)] = r; flush(); return r
}
function forget(name) { ensure(); const k = norm(name); if (!data[k]) return false; delete data[k]; flush(); return true }
// the whole clause is a routine's name, optionally "run X" / "do X"
function match(text) {
  ensure()
  const n = norm(text); if (!n) return null
  return data[n] || data[n.replace(/^(?:run|do)\s+/, '')] || null
}

module.exports = { init, list, get, save, forget, match, norm }
