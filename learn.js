// "Learn this PDF / page / site / folder": saves what the user teaches Arrow Buddy, with Claude's notes, so the
// voice session can answer questions about it later (claude.js gives it read-only access to the knowledge folder).
//   <dir>/knowledge/index.json                  list of learned items
//   <dir>/knowledge/<slug>/{notes.md, meta.json, source.txt | source.pdf | files/}
const { spawn, execFile } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')
const claude = require('./claude')

const HANDS = [path.join(__dirname, 'hands', 'target', 'release', 'arrow-hands.exe'),
  path.join(process.resourcesPath || '', 'arrow-hands.exe')].find(p => fs.existsSync(p))
const TIMEOUT = 10 * 60 * 1000
const HOME = os.homedir()
const EXTS = ['pdf', 'docx', 'txt', 'md']
let base = path.join(process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming'), 'Arrow Buddy')
let busy = false; const queue = []

const kdir = () => path.join(base, 'knowledge')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '')
const slugify = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'item'

function init(dir) {
  if (dir) base = dir
  fs.mkdirSync(kdir(), { recursive: true })
  if (!fs.existsSync(path.join(kdir(), 'index.json'))) writeIndex([])
  try { claude.refreshKnowledge(kdir()) } catch {}
  return kdir()
}
function readIndex() { try { return JSON.parse(fs.readFileSync(path.join(kdir(), 'index.json'), 'utf8')).items || [] } catch { return [] } }
function writeIndex(items) {
  fs.mkdirSync(kdir(), { recursive: true })
  fs.writeFileSync(path.join(kdir(), 'index.json'), JSON.stringify({ items }, null, 2))
  try { claude.refreshKnowledge(kdir()) } catch {}
}
function list() { return readIndex() }

// ---------- what the user said -> a job ----------
const VERB = '(?:learn|read|study|remember|memorize)'
const URL_RE = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/
function findLearned(q) {
  const n = norm(q); if (!n) return null
  const items = readIndex()
  return items.find(i => norm(i.title) === n || i.slug === slugify(q)) ||
    items.find(i => norm(i.title).includes(n) || n.includes(norm(i.title))) || null
}
function parseCommand(text) {
  let t = String(text || '').toLowerCase().replace(/[^\w\s./:#?&=%~+-]/g, ' ').replace(/\s+/g, ' ').trim()
  // speech comes with punctuation and polite filler: "Hey Arrow, can you please learn this page for me?"
  t = t.replace(/[.?!,:;]+$/, '').replace(/^(?:(?:hey |hi |ok |okay )?arrow |hey |okay |ok |so |now |and |please |can you |could you |would you |will you |i want you to |i need you to |go ahead and |i'd like you to |try to )+/, '')
    .replace(/ (?:please|for me|now|right now|okay|ok)$/, '').trim()
  let m
  if ((m = t.match(/^(?:forget|unlearn)\s+(?:about\s+)?(?:the\s+|my\s+)?(.+)$/))) {
    const it = findLearned(m[1]); return it ? { kind: 'forget', target: it.title } : null
  }
  if (new RegExp(`^${VERB} (?:this|that|the|my) (?:open |current )?(?:pdf|document|file)$`).test(t)) return { kind: 'pdf-open' }
  if (new RegExp(`^${VERB} (?:this|that|this one|that one|it|what'?s on (?:my |the )?screen|what i'?m (?:looking at|reading)|everything here)$`).test(t)) return { kind: 'this' }
  if (new RegExp(`^${VERB} (?:this|that|the current) (?:page|tab|website|site|article|web page)$`).test(t)) return { kind: 'page' }
  if ((m = t.match(new RegExp(`^${VERB} (?:everything|all(?: the)? (?:files|documents|pdfs))\\s+(?:in|from|on|inside)\\s+(?:my |the )?(.+?)(?: folder| directory)?$`))))
    return { kind: 'folder', target: m[1] }
  if ((m = t.match(new RegExp(`^${VERB} (?:the |my )?(.+?) folder$`)))) return { kind: 'folder', target: m[1] }
  if ((m = t.match(new RegExp(`^${VERB} (?:the |my )?(?:website|site|web page|page) (.+)$`)))) {
    let x = m[1].replace(/ dot /g, '.').replace(/\s+/g, ''); if (!/\./.test(x)) x += '.com'
    return { kind: 'url', target: normUrl(x) }
  }
  if ((m = t.match(new RegExp(`^${VERB} (?:the |my |this )?(?:file |document |pdf )?(.+?)(?:\\.| )(pdf|docx|txt|md)$`))))
    return { kind: 'file', target: m[1].trim() + '.' + m[2] }
  if (new RegExp(`^${VERB} (?:the |my )(resume|cv)$`).test(t)) return { kind: 'file', target: t.split(' ').pop() }
  if ((m = t.match(new RegExp(`^${VERB} (?:the |this )?(\\S+)$`))) && URL_RE.test(m[1].replace(/ dot /g, '.'))) return { kind: 'url', target: normUrl(m[1]) }
  if ((m = t.match(new RegExp(`^${VERB} (.+ dot [a-z]{2,}(?: .+)?)$`)))) { const u = m[1].replace(/ dot /g, '.').replace(/\s+/g, ''); if (URL_RE.test(u)) return { kind: 'url', target: normUrl(u) } }
  // "learn about photosynthesis", "study everything about the french revolution": research it on the web
  if ((m = t.match(new RegExp(`^${VERB} (?:everything |all |more |a lot )?(?:about|on|regarding|up on) (.+)$`)))) return { kind: 'topic', target: m[1] }
  return null
}
const normUrl = u => /^https?:\/\//.test(u) ? u : 'https://' + u

// ---------- hands / clipboard ----------
function hands(name, args) {
  return new Promise(res => {
    if (!HANDS) return res(null)
    const p = spawn(HANDS, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: process.env })
    let s = ''; p.stdout.on('data', d => s += d)
    p.on('close', () => { try { const r = JSON.parse(s.trim().split('\n').pop()).result; res(r && !r.isError ? r : null) } catch { res(null) } })
    p.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) + '\n')
  })
}
async function windows() {
  const r = await hands('list_windows', {})
  try { return JSON.parse(r.content[0].text) } catch { return [] }
}
function ps(script, input) {
  return new Promise(res => {
    const p = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8;[Console]::InputEncoding=[Text.Encoding]::UTF8;' + script],
    { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 30000, encoding: 'utf8' }, (e, out) => res(e ? '' : out))
    p.stdin.end(input || '')
  })
}
function electronClip() { try { const c = require('electron').clipboard; return c && c.readText ? c : null } catch { return null } }
async function readClip() { const c = electronClip(); return c ? c.readText() : (await ps('Get-Clipboard -Raw')).replace(/\r?\n$/, '') }
async function writeClip(t) { const c = electronClip(); if (c) c.writeText(t); else await ps('$t=[Console]::In.ReadToEnd(); if ($t -eq "") { Set-Clipboard -Value $null } else { Set-Clipboard -Value $t }', t) }

const BROWSER = /^(chrome|msedge|firefox|brave|opera)\.exe$/i
const cleanTitle = t => String(t).replace(/\s+-\s+(Google Chrome|Microsoft.? Edge|Mozilla Firefox|Brave|Opera)$/i, '').replace(/\s+-\s+(Personal|Work|Profile \d+|.+ \(.+\))$/i, '').trim()

async function captureWindow(w, step) {
  step('Copying the page text')
  const before = await readClip().catch(() => '')
  const marker = '__arrow_marker_' + Date.now(); await writeClip(marker)
  await hands('window', { action: 'focus', match: w.title.slice(0, 60) }); await sleep(500)
  await hands('key', { keys: 'ctrl+a' }); await sleep(200)
  await hands('key', { keys: 'ctrl+c' }); await sleep(500)
  await hands('key', { keys: 'escape' })
  let text = await readClip().catch(() => '')
  await writeClip(before).catch(() => {})
  if (!text || text === marker) text = ''
  return text
}

// ---------- finding files ----------
function roots() {
  const r = ['Desktop', 'Documents', 'Downloads'].map(d => path.join(HOME, d))
  for (const o of [process.env.OneDrive, path.join(HOME, 'OneDrive')]) if (o) r.push(o, path.join(o, 'Desktop'), path.join(o, 'Documents'))
  return [...new Set(r)].filter(p => fs.existsSync(p))
}
function search(name, { dirs = false, exts = null } = {}) {
  const want = norm(name.replace(/\.[a-z0-9]+$/i, '')), words = name.toLowerCase().replace(/\.[a-z0-9]+$/i, '').split(/[^a-z0-9]+/).filter(Boolean)
  const end = Date.now() + 5000, hits = []
  const walk = (d, depth) => {
    if (Date.now() > end || depth > 4) return
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'AppData') continue
      const full = path.join(d, e.name), isDir = e.isDirectory()
      if (isDir) { if (dirs) score(full, e.name); walk(full, depth + 1) }
      else if (!dirs && (!exts || exts.includes(path.extname(e.name).slice(1).toLowerCase()))) score(full, e.name)
    }
  }
  const score = (full, fname) => {
    const b = norm(fname.replace(/\.[a-z0-9]+$/i, '')); let s = 0
    if (b === want) s = 3; else if (b.startsWith(want) || (want && want.startsWith(b) && b.length > 3)) s = 2
    else if (want && b.includes(want)) s = 1.5; else if (words.length && words.every(w => b.includes(w))) s = 1
    if (s) { let m = 0; try { m = fs.statSync(full).mtimeMs } catch {} hits.push({ full, s, m }) }
  }
  for (const r of roots()) walk(r, 0)
  hits.sort((a, b) => b.s - a.s || b.m - a.m)
  return hits[0] ? hits[0].full : null
}

// ---------- reading sources ----------
async function docxText(file) {
  const xml = await ps('Add-Type -AssemblyName System.IO.Compression.FileSystem;$z=[IO.Compression.ZipFile]::OpenRead($args[0]);' +
    '$e=$z.GetEntry("word/document.xml");$r=New-Object IO.StreamReader($e.Open());$r.ReadToEnd();$r.Close();$z.Dispose()'.replace('$args[0]', "'" + file.replace(/'/g, "''") + "'"))
  return xml.replace(/<\/w:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}
/** copy a file into the item folder in a form Claude can read; returns the relative name (or null) */
async function stage(file, work, rel) {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (fs.statSync(file).size > 80 * 1024 * 1024) return null
  fs.mkdirSync(path.dirname(path.join(work, rel)), { recursive: true })
  if (ext === 'pdf') { fs.copyFileSync(file, path.join(work, rel)); return rel }
  const out = rel.replace(/\.[^.]+$/, '') + '.txt'
  const txt = ext === 'docx' ? await docxText(file) : fs.readFileSync(file, 'utf8')
  fs.writeFileSync(path.join(work, out), txt); return out
}

// ---------- Claude does the reading ----------
function runClaude(prompt, work, tools, step) {
  return new Promise((resolve, reject) => {
    const p = spawn(claude.claudeExe(), ['-p', '--output-format', 'json', '--model', claude.state.model, '--effort', 'low', '--tools', tools, '--allowedTools', tools,
      '--add-dir', work, '--setting-sources', 'local', '--no-session-persistence'], { cwd: work, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = '', done = false
    const timer = setTimeout(() => { if (!done) { p.kill(); reject(new Error('Claude took longer than 10 minutes.')) } }, TIMEOUT)
    const beat = setInterval(() => step('Still reading'), 30000)
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8')
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d)
    p.on('error', e => { done = true; clearTimeout(timer); clearInterval(beat); reject(e) })
    p.on('close', code => {
      done = true; clearTimeout(timer); clearInterval(beat)
      let j = null; try { j = JSON.parse(out) } catch {}
      if (j) claude.addSpend(+j.total_cost_usd || 0)              // learning counts toward the 15% too
      if (code === 0 && j && !j.is_error && String(j.result || '').trim()) resolve(String(j.result).trim())
      else reject(new Error(/login|auth|sign/i.test(err + out) ? 'Claude Code is not signed in. Run `claude` once in a terminal.' : 'Claude failed: ' + (err || out).trim().slice(0, 200)))
    })
    p.stdin.end(prompt)
  })
}
const FORMAT = 'Reply with ONLY the notes in markdown, in exactly this shape:\n' +
  '# <short title of the material>\nSUMMARY: <one line>\nTOPICS: <3-6 main topics, comma separated>\nPAGES: <page count, or unknown>\n' +
  '<then thorough notes: a summary, key points, names, numbers, dates, definitions, each with page/section references like (p. 12) or (section "Name")>\n' +
  'Be complete enough that questions can be answered from the notes alone; keep it under about 2500 words. Do not add any other text.'

// ---------- one job ----------
async function work(job, step) {
  fs.mkdirSync(kdir(), { recursive: true })
  const tmp = path.join(kdir(), '_work-' + Date.now()); fs.mkdirSync(tmp, { recursive: true })
  let source = '', title = '', what, tools = 'Read,Glob'
  try {
    if (job.kind === 'this') {
      const top = (await windows()).find(w => !w.minimized && /\.pdf\b/i.test(w.title))
      job = { ...job, kind: top ? 'pdf-open' : 'page' }
    }
    const kind = job.kind
    if (kind === 'topic') {
      title = job.target.replace(/\b\w/g, c => c.toUpperCase()); source = 'web: ' + job.target; tools = 'WebSearch,WebFetch,Read,Glob'
      what = `Research "${job.target}" on the web: search, then fetch the 3 to 6 best sources (textbook-style, encyclopedias, university pages), and build study notes as if for a student learning the topic. Cite the source URL for each fact.`
    } else if (kind === 'page' || kind === 'pdf-open') {
      const wins = (await windows()).filter(w => BROWSER.test(w.app) && !w.minimized)
      let pdfName = null, w = null
      if (kind === 'pdf-open') {
        const all = await windows()
        for (const x of all) { const seg = String(x.title).split(/ - | – | — /).find(s => /\.pdf\b/i.test(s)); if (seg) { pdfName = seg.match(/[^\\/]*?\.pdf/i)[0].trim(); w = x; break } }
        if (!pdfName) throw new Error('I cannot see a PDF open. Open it first, or tell me its file name.')
        step('Looking for ' + pdfName)
        const found = search(pdfName, { exts: ['pdf'] })
        if (found) {
          const rel = await stage(found, tmp, 'source.pdf'); title = path.basename(found, '.pdf'); source = found
          what = `The PDF is ${path.join(tmp, rel)}.`
        } else if (BROWSER.test(w.app)) { job = { ...job, kind: 'page' }; title = pdfName.replace(/\.pdf$/i, '') }
        else throw new Error(`I found "${pdfName}" open but not in Downloads, Desktop or Documents.`)
      }
      if (job.kind === 'page') {
        w = w || wins[0]
        if (!w) throw new Error('I cannot see a Chrome or Edge window.')
        const text = await captureWindow(w, step)
        if (text.length < 40) throw new Error('I could not copy any text from that page.')
        fs.writeFileSync(path.join(tmp, 'source.txt'), text)
        title = title || cleanTitle(w.title); source = w.title
        what = `The page text copied from the browser tab "${title}" is ${path.join(tmp, 'source.txt')}. Read it in chunks if it is long.`
      }
    } else if (kind === 'url') {
      title = job.target.replace(/^https?:\/\//, ''); source = job.target; tools = 'Read,WebFetch,Glob'
      what = `Fetch ${job.target} with WebFetch (also follow a few important links on the same site if it is a multi-page site, at most 6 fetches).`
    } else if (kind === 'file') {
      const found = fs.existsSync(job.target) ? job.target : search(job.target, { exts: EXTS })
      if (!found) throw new Error(`I could not find a file called ${job.target} in Desktop, Documents or Downloads.`)
      step('Found ' + path.basename(found))
      const rel = await stage(found, tmp, 'source' + path.extname(found).toLowerCase().replace(/^\.(docx|txt|md)$/, '.txt'))
      if (!rel) throw new Error('That file is too big.')
      title = path.basename(found, path.extname(found)); source = found
      what = `The material is ${path.join(tmp, rel)}.`
    } else if (kind === 'folder') {
      const dir = fs.existsSync(job.target) && fs.statSync(job.target).isDirectory() ? job.target : search(job.target, { dirs: true })
      if (!dir) throw new Error(`I could not find a folder called ${job.target}.`)
      step('Reading folder ' + path.basename(dir))
      const files = []
      const walk = (d, depth) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
        for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) { if (depth < 3) walk(f, depth + 1) } else if (EXTS.includes(path.extname(e.name).slice(1).toLowerCase())) files.push(f) } }
      walk(dir, 0)
      files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
      const names = []
      for (const f of files.slice(0, 30)) { const rel = await stage(f, tmp, path.join('files', path.basename(f))); if (rel) names.push(rel) }
      if (!names.length) throw new Error('That folder has no PDF, Word, text or markdown files.')
      title = path.basename(dir); source = dir
      what = `The material is ${names.length} files in ${path.join(tmp, 'files')}. Use Glob to list them and read each one (note which file each fact comes from).`
    }
    step('Claude is reading ' + title)
    const prompt = `You are making study notes so a voice assistant can later answer questions about this material.\n${what}\n` +
      'For PDFs, read in page ranges of at most 20 pages at a time until you have covered the whole document. Only read; never ask questions.\n' + FORMAT
    const out = await runClaude(prompt, tmp, tools, step)
    // pull the header lines out of Claude's reply
    const get = k => { const m = out.match(new RegExp('^' + k + ':\\s*(.+)$', 'mi')); return m ? m[1].trim() : '' }
    const heading = (out.match(/^#\s+(.+)$/m) || [])[1]
    title = (heading || title).trim().slice(0, 100)
    const summary = get('SUMMARY') || title, topics = get('TOPICS'), pages = parseInt(get('PAGES'), 10) || undefined
    const notes = out.replace(/^PAGES:.*\n?/mi, '').replace(/^TOPICS:.*\n?/mi, 'Topics: ' + topics + '\n')
    const slug = slugify(title), dest = path.join(kdir(), slug)
    fs.writeFileSync(path.join(tmp, 'notes.md'), notes)
    const meta = { title, kind: job.kind, source, learnedAt: new Date().toISOString(), ...(pages ? { pages } : {}) }
    fs.writeFileSync(path.join(tmp, 'meta.json'), JSON.stringify(meta, null, 2))
    fs.rmSync(dest, { recursive: true, force: true }); fs.renameSync(tmp, dest)
    writeIndex([...readIndex().filter(i => i.slug !== slug), { title, slug, kind: job.kind, source, summary, learnedAt: meta.learnedAt }])
    return `Done learning ${title}${pages ? ': ' + pages + ' pages' : ''}.${topics ? ' Main topics: ' + topics + '.' : ''}`
  } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e }
}

function forget(q) {
  const it = findLearned(q); if (!it) return null
  fs.rmSync(path.join(kdir(), it.slug), { recursive: true, force: true })
  writeIndex(readIndex().filter(i => i.slug !== it.slug))
  return it
}

/** start a learn job in the background; cb gets {type:'step'|'done'|'error', text}. One at a time (queued). */
function start(job, cb) {
  if (job.kind === 'forget') { const it = forget(job.target); cb(it ? { type: 'done', text: `Forgot ${it.title}.` } : { type: 'error', text: `I have not learned anything called ${job.target}.` }); return }
  if (claude.overCap()) { cb({ type: 'error', text: 'I have used my fifteen percent of your Claude limit for these five hours, so I will learn that when the limit resets.' }); return }
  queue.push({ job, cb }); if (queue.length > 1) cb({ type: 'step', text: 'Queued' }); next()
}
async function next() {
  if (busy || !queue.length) return
  busy = true; const { job, cb } = queue.shift()
  try { cb({ type: 'done', text: await work(job, text => cb({ type: 'step', text })) }) }
  catch (e) { cb({ type: 'error', text: e.message || String(e) }) }
  busy = false; next()
}

module.exports = { init, parseCommand, start, list, forget, dir: () => base, kdir }
