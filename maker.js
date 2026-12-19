// Head Maker: Collection (switch / rename / delete) + Create / Upload (build and customise a head).
import { createAvatar } from './vendor/avatar-web.js'
import { OPTIONS, DEFAULT_SPEC, buildHead, specFromImage } from './heads.js'
import { createHead } from './drawn.js'

const $ = s => document.querySelector(s)
const api = window.buddy.heads
let store = { activeId: null, heads: [] }

// ---------- tabs ----------
function showTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === name))
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === name))
  if (name === 'create') renderPreview()
}
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => showTab(t.dataset.tab)))

const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 1800) }
function confirmBox(text) {
  return new Promise(res => {
    $('#confirmText').textContent = text; $('#confirm').classList.add('on')
    const done = v => { $('#confirm').classList.remove('on'); $('#cYes').onclick = $('#cNo').onclick = null; res(v) }
    $('#cYes').onclick = () => done(true); $('#cNo').onclick = () => done(false)
  })
}

// ---------- collection ----------
let thumbs = []
function renderCollection() {
  thumbs.forEach(a => a.destroy()); thumbs = []
  const grid = $('#grid'); grid.innerHTML = ''
  const active = store.heads.find(h => h.id === store.activeId)
  $('#nowName').textContent = active ? active.name : '—'

  for (const h of store.heads) {
    const card = document.createElement('div')
    card.className = 'card' + (h.id === store.activeId ? ' active' : '')
    card.innerHTML = `
      <div class="badges">${h.id === store.activeId ? '<span class="badge act">On cursor</span>' : ''}${h.preset ? '<span class="badge">Preset</span>' : ''}${h.drawn ? '<span class="badge">Drawn</span>' : ''}${h.model ? '<span class="badge">3D model</span>' : ''}</div>
      <div class="thumb"><div class="av"></div></div>
      <div class="name"><span></span><button class="btn icon ghost" title="Rename" data-act="rename">✎</button></div>
      <label class="hsize" title="This head's size, on top of the overall size">Head size <input type="range" min="0.6" max="2" step="0.05" value="${h.scale || 1}" data-act="scale" /> <b>${Math.round((h.scale || 1) * 100)}%</b></label>
      <div class="row">
        <button class="btn primary grow" data-act="use" ${h.id === store.activeId ? 'disabled' : ''}>${h.id === store.activeId ? 'In use' : 'Use'}</button>
        <button class="btn" data-act="edit" ${h.drawn || h.model ? 'disabled title="Hand-drawn heads cannot be customised"' : ''}>Edit</button>
        <button class="btn icon" title="Duplicate" data-act="dup">⧉</button>
        <button class="btn icon danger" title="Delete" data-act="del" ${store.heads.length <= 1 ? 'disabled' : ''}>🗑</button>
      </div>`
    card.querySelector('.name span').textContent = h.name
    grid.append(card)
    try {
      // draws, then rests (saves CPU with many heads); wakes up when you hover the card
      const av = createHead(createAvatar, card.querySelector('.av'), h, { size: 92, settleAfterMs: 1500, ariaLabel: h.name })
      thumbs.push(av)
      card.addEventListener('mouseenter', () => av.setState('happy'))
      card.addEventListener('mouseleave', () => av.setState('idle'))
    } catch (e) { card.querySelector('.av').textContent = '⚠ ' + e.message.slice(0, 60) }

    const hsz = card.querySelector('[data-act="scale"]')
    hsz.addEventListener('input', () => { hsz.nextElementSibling.textContent = Math.round(hsz.value * 100) + '%' })
    hsz.addEventListener('change', () => api.scale(h.id, +hsz.value))
    card.addEventListener('click', async e => {
      const act = e.target.closest('[data-act]')?.dataset.act
      if (act === 'use') { await api.activate(h.id); toast(`${h.name} is on your cursor`) }
      if (act === 'edit' && !h.drawn && !h.model) editHead(h)
      if (act === 'dup') {
        const copy = { ...h, id: crypto.randomUUID(), name: (h.name + ' copy').slice(0, 40), preset: false }
        await api.save(copy); toast('Duplicated')
      }
      if (act === 'del' && await confirmBox(`Delete "${h.name}"? This can't be undone.`)) { await api.remove(h.id); toast('Deleted') }
      if (act === 'rename') startRename(card, h)
    })
  }
  const add = document.createElement('div')
  add.className = 'card newcard'
  add.innerHTML = '<div><div class="plus">+</div><b>New head</b><br><small>Build one or start from an image</small></div>'
  add.onclick = () => { newHead(); showTab('create') }
  grid.append(add)
}
function startRename(card, h) {
  const box = card.querySelector('.name')
  box.innerHTML = '<input maxlength="40" />'
  const inp = box.querySelector('input'); inp.value = h.name; inp.focus(); inp.select()
  const finish = async ok => { if (ok && inp.value.trim()) await api.rename(h.id, inp.value.trim()); else renderCollection() }
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false) })
  inp.addEventListener('blur', () => finish(true))
}

// ---------- create / customise ----------
let spec = { ...DEFAULT_SPEC }, editingId = null, editingPreset = false
let preview = null, previewState = 'idle'

// build the chip groups from the option lists
document.querySelectorAll('.chips[data-key]').forEach(box => {
  const key = box.dataset.key
  for (const [value, label] of OPTIONS[key]) {
    const b = document.createElement('button')
    b.className = 'chip'; b.textContent = label; b.dataset.value = value
    b.onclick = () => { spec[key] = value; syncControls(); renderPreview() }
    box.append(b)
  }
})
document.querySelectorAll('#controls input[data-key]').forEach(inp => {
  inp.addEventListener('input', () => {
    const k = inp.dataset.key
    spec[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? +inp.value : inp.value
    renderPreview()
  })
})
function syncControls() {
  document.querySelectorAll('.chips[data-key]').forEach(box =>
    box.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.value === spec[box.dataset.key])))
  document.querySelectorAll('#controls input[data-key]').forEach(inp => {
    const v = spec[inp.dataset.key]
    if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v
  })
}

let raf = 0
function renderPreview() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(() => {
    const { character } = buildHead(spec, $('#name').value || 'Preview')
    preview?.destroy(); preview = null
    const host = $('#preview'); host.innerHTML = ''
    try { preview = createAvatar(host, { character, size: 190, state: previewState, followPointer: true, ariaLabel: 'Preview' }) }
    catch (e) { host.textContent = '⚠ ' + e.message }
  })
}
$('#moods').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || !preview) return
  if (b.dataset.state) { previewState = b.dataset.state; preview.setState(previewState) }
  if (b.dataset.gesture) preview.poke(b.dataset.gesture)
})

function newHead() {
  spec = { ...DEFAULT_SPEC }; editingId = null; editingPreset = false
  $('#name').value = ''; $('#editing').textContent = ''
  $('#drop').classList.remove('has'); $('#dropImg').removeAttribute('src')
  syncControls(); renderPreview()
}
function editHead(h) {
  spec = { ...DEFAULT_SPEC, ...(h.spec || {}) }; editingId = h.id; editingPreset = !!h.preset
  $('#name').value = h.name
  $('#editing').textContent = h.preset ? `Editing the preset "${h.name}" — saving makes your own copy.` : `Editing "${h.name}"`
  $('#drop').classList.remove('has')
  syncControls(); showTab('create')
}
$('#reset').onclick = newHead

async function save(activate) {
  const name = ($('#name').value.trim() || 'My head').slice(0, 40)
  const { character, top } = buildHead(spec, name)
  const id = editingId && !editingPreset ? editingId : crypto.randomUUID()
  await api.save({ id, name, spec: { ...spec }, character, top, activate })
  editingId = id; editingPreset = false
  $('#editing').textContent = `Editing "${name}"`
  toast(activate ? `${name} is on your cursor` : `Saved "${name}" to your collection`)
}
$('#save').onclick = () => save(false)
$('#saveUse').onclick = () => save(true)

// ---------- image upload ----------
const drop = $('#drop'), file = $('#file')
async function useImage(f) {
  if (!f || !f.type.startsWith('image/')) { toast('That is not an image'); return }
  const url = URL.createObjectURL(f)
  const img = new Image()
  img.onload = () => {
    const guessed = specFromImage(img)
    spec = { ...spec, ...guessed }
    $('#dropImg').src = url; drop.classList.add('has')
    if (!$('#name').value.trim()) $('#name').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 40)
    syncControls(); renderPreview()
    toast('Built from your image — tweak it below')
  }
  img.onerror = () => toast('Could not read that image')
  img.src = url
}
file.addEventListener('change', () => useImage(file.files[0]))
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
drop.addEventListener('dragleave', () => drop.classList.remove('over'))
drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); useImage(e.dataTransfer.files[0]) })
// paste an image anywhere on the Create tab
addEventListener('paste', e => {
  const item = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))
  if (item) { showTab('create'); useImage(item.getAsFile()) }
})

// ---------- the AI helper switch (local model, Alt+Q only; Claude's Alt+A is always on) ----------
const aiIn = $('#ai')
const showAi = on => { aiIn.checked = !!on; $('#aiState').textContent = on ? 'On: Alt+Q to snip and ask' : 'Off: local model not running' }
aiIn.addEventListener('change', async () => showAi(await window.buddy.ai.set(aiIn.checked)))
window.buddy.ai.onChange(showAi)
showAi(await window.buddy.ai.get())

// ---------- overall size ----------
const sizeIn = $('#size'), sizeVal = $('#sizeVal')
const showSize = px => { sizeIn.value = px; sizeVal.textContent = px + 'px' }
let sizeT = 0
sizeIn.addEventListener('input', () => {
  sizeVal.textContent = sizeIn.value + 'px'
  clearTimeout(sizeT); sizeT = setTimeout(() => window.buddy.size.set(+sizeIn.value), 120)   // live, lightly throttled
})
window.buddy.size.onChange(showSize)
showSize(await window.buddy.size.get())

// ---------- start ----------
api.onChange(s => { store = s; renderCollection() })
store = await api.get()
renderCollection()
newHead()
