// Convert window: pick or drop a file, choose a format, convert next to the original.
const api = window.buddy.convert
const $ = s => document.querySelector(s)
let file = null, target = null, lastOut = null, busy = false

const KIND_NAMES = { image: 'Photo', video: 'Video', audio: 'Audio', text: 'Document', slides: 'Slides', sheet: 'Spreadsheet', pdf: 'PDF' }
const fmtSize = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB'
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`
const AUDIO_OUT = ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'opus', 'aiff']

async function load(p) {
  if (!p || busy) return
  const info = await api.probe(p)
  file = p; target = null; lastOut = null
  $('#links').classList.remove('on'); $('#bar').style.display = 'none'
  const name = p.split(/[\\/]/).pop(), ext = name.includes('.') ? name.split('.').pop() : '?'
  $('#badge').textContent = ext.slice(0, 4)
  $('#fname').textContent = name
  const bits = [KIND_NAMES[info.kind] || 'Unknown type', fmtSize(info.size)]
  if (info.width) bits.push(`${info.width}×${info.height}`)
  if (info.duration) bits.push(fmtTime(info.duration))
  if (info.fps) bits.push(Math.round(info.fps) + ' fps')
  $('#fdesc').textContent = bits.join(', ')
  const chips = $('#chips'); chips.innerHTML = ''
  if (!info.kind) { setStatus("This file type can't be converted yet. Try a photo, video, audio file, document or PDF.", 'err'); $('#formats').hidden = $('#opts').hidden = true; $('#go').disabled = true; return }
  if (info.missing) { setStatus(`${info.missing} is needed for this kind of file and isn't installed.`, 'err'); $('#formats').hidden = true; $('#go').disabled = true; return }
  $('#toLabel').textContent = info.kind === 'video' ? 'Convert to (the last four keep only the sound)' : 'Convert to'
  for (const t of info.targets) {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = t.toUpperCase(); b.setAttribute('aria-pressed', 'false')
    b.title = info.kind === 'video' && AUDIO_OUT.includes(t) ? 'Sound only' : ''
    b.onclick = () => { target = t; chips.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b))); $('#go').disabled = false; $('#go').textContent = `Convert to ${t.toUpperCase()}`; setStatus('') }
    chips.append(b)
  }
  $('#formats').hidden = false; $('#opts').hidden = !['image', 'video', 'audio'].includes(info.kind)
  $('#go').disabled = true; $('#go').textContent = 'Convert'
  setStatus('Pick the format you want.')
}
function setStatus(t, cls = '') { const s = $('#status'); s.textContent = t; s.className = 'status ' + cls }

$('#drop').onclick = async () => load(await api.pick())
$('#drop').onkeydown = async e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); load(await api.pick()) } }
for (const ev of ['dragenter', 'dragover']) document.addEventListener(ev, e => { e.preventDefault(); $('#drop').classList.add('over') })
document.addEventListener('dragleave', () => $('#drop').classList.remove('over'))
document.addEventListener('drop', e => { e.preventDefault(); $('#drop').classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) load(api.pathOf(f)) })

$('#go').onclick = async () => {
  if (!file || !target || busy) return
  busy = true; $('#go').disabled = true; $('#links').classList.remove('on')
  const bar = $('#bar'); bar.style.display = 'block'; bar.classList.add('busy'); $('#fill').style.width = '35%'
  setStatus(`Converting to ${target.toUpperCase()}…`)
  const res = await api.run(file, target, { keepQuality: $('#keep').checked })
  busy = false; bar.classList.remove('busy')
  if (res.ok) { $('#fill').style.width = '100%'; lastOut = res.out; setStatus('Saved as ' + res.out.split(/[\\/]/).pop(), 'ok'); $('#links').classList.add('on') }
  else { bar.style.display = 'none'; setStatus("Couldn't convert it: " + res.error, 'err') }
  $('#go').disabled = false
}
api.onProgress(p => { const bar = $('#bar'); bar.classList.remove('busy'); $('#fill').style.width = Math.round(p * 100) + '%' })
$('#show').onclick = () => lastOut && api.show(lastOut)
$('#open').onclick = () => lastOut && api.open(lastOut)
api.onFile(load)
