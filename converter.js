// Convert a file to another format, keeping it as close to the original as the target allows.
// Images → ImageMagick, video & audio → FFmpeg (+ ffprobe), documents → LibreOffice (headless).
const { spawn, execFile } = require('child_process')
const path = require('path')
const fs = require('fs')
const os = require('os')

// ---------- tools ----------
function findTool(name, globs) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const p = path.join(dir, name + '.exe'); if (fs.existsSync(p)) return p
  }
  for (const g of globs) {
    const [base, pattern, rest] = g
    if (!fs.existsSync(base)) continue
    for (const d of fs.readdirSync(base)) if (pattern.test(d)) { const p = path.join(base, d, rest); if (fs.existsSync(p)) return p }
  }
  return null
}
const LOCAL = process.env.LOCALAPPDATA || ''
const TOOLS = {
  get ffmpeg() { return this._ff ??= findTool('ffmpeg', [[path.join(LOCAL, 'Microsoft/WinGet/Packages'), /^Gyan\.FFmpeg/, 'ffmpeg-9.1-full_build/bin/ffmpeg.exe']]) || findWinget('ffmpeg.exe') },
  get ffprobe() { return this._fp ??= (this.ffmpeg && path.join(path.dirname(this.ffmpeg), 'ffprobe.exe')) },
  get magick() { return this._mg ??= findTool('magick', [['C:/Program Files', /^ImageMagick/, 'magick.exe']]) },
  get soffice() { return this._so ??= ['C:/Program Files/LibreOffice/program/soffice.exe', 'C:/Program Files (x86)/LibreOffice/program/soffice.exe'].find(p => fs.existsSync(p)) || null },
}
function findWinget(exe) {   // any version of the Gyan FFmpeg winget package
  const base = path.join(LOCAL, 'Microsoft/WinGet/Packages')
  if (!fs.existsSync(base)) return null
  for (const d of fs.readdirSync(base).filter(d => /^Gyan\.FFmpeg/.test(d))) {
    for (const sub of fs.readdirSync(path.join(base, d))) { const p = path.join(base, d, sub, 'bin', exe); if (fs.existsSync(p)) return p }
  }
  return null
}

// ---------- what converts to what ----------
const KINDS = {
  image: { in: ['png', 'jpg', 'jpeg', 'jfif', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'avif', 'ico', 'svg', 'psd'],
           out: ['png', 'jpg', 'webp', 'avif', 'gif', 'bmp', 'tiff', 'heic', 'ico', 'pdf'] },
  video: { in: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', '3gp', 'ts', 'mts', 'm2ts'],
           out: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'gif', 'mp3', 'wav', 'm4a', 'flac'] },
  audio: { in: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wma', 'aiff', 'aif'],
           out: ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'opus', 'aiff'] },
  text:  { in: ['docx', 'doc', 'odt', 'rtf', 'txt', 'html', 'htm', 'wpd', 'pages'], out: ['pdf', 'docx', 'odt', 'rtf', 'txt', 'html'] },
  slides:{ in: ['pptx', 'ppt', 'odp', 'key'], out: ['pdf', 'pptx', 'odp', 'png'] },
  sheet: { in: ['xlsx', 'xls', 'ods', 'csv'], out: ['pdf', 'xlsx', 'ods', 'csv', 'html'] },
  pdf:   { in: ['pdf'], out: ['docx', 'odt', 'png', 'jpg'] },
}
const extOf = f => path.extname(f).slice(1).toLowerCase()
function kindOf(file) { const e = extOf(file); return Object.keys(KINDS).find(k => KINDS[k].in.includes(e)) || null }
function targetsFor(file) { const k = kindOf(file); return k ? KINDS[k].out.filter(o => o !== extOf(file) && !(o === 'jpg' && extOf(file) === 'jpeg')) : [] }

function outPath(file, ext) {
  const dir = path.dirname(file), base = path.basename(file, path.extname(file))
  let p = path.join(dir, `${base}.${ext}`), n = 1
  while (fs.existsSync(p)) p = path.join(dir, `${base} (converted${n > 1 ? ' ' + n : ''}).${ext}`), n++
  return p
}
const run = (exe, args, onLine) => new Promise((res, rej) => {
  const p = spawn(exe, args, { windowsHide: true })
  let err = ''
  p.stdout.on('data', d => onLine && String(d).split(/\r?\n/).forEach(l => l && onLine(l)))
  p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-8000) })
  p.on('error', rej)
  p.on('close', code => code === 0 ? res() : rej(new Error(err.trim().split(/\r?\n/).slice(-3).join(' ') || `exit ${code}`)))
})

// ---------- probing (shown in the window, and used to keep the original settings) ----------
function probe(file) {
  return new Promise(res => {
    const k = kindOf(file), info = { kind: k, size: fs.statSync(file).size, targets: targetsFor(file), missing: missingTool(k) }
    if ((k === 'video' || k === 'audio') && TOOLS.ffprobe && fs.existsSync(TOOLS.ffprobe)) {
      execFile(TOOLS.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { windowsHide: true }, (e, out) => {
        try {
          const j = JSON.parse(out), v = j.streams.find(s => s.codec_type === 'video'), a = j.streams.find(s => s.codec_type === 'audio')
          Object.assign(info, { duration: +j.format.duration || 0, vcodec: v?.codec_name, width: v?.width, height: v?.height,
            fps: v ? (([n, d]) => (+d ? n / d : +n || 0))(String(v.avg_frame_rate || '0').split('/')) : 0, acodec: a?.codec_name, audioTracks: j.streams.filter(s => s.codec_type === 'audio').length })
        } catch {}
        res(info)
      })
    } else if (k === 'image' && TOOLS.magick) {
      execFile(TOOLS.magick, ['identify', '-format', '%w %h %n\n', file], { windowsHide: true }, (e, out) => {
        const [w, h, n] = String(out || '').split('\n')[0].split(' ').map(Number); Object.assign(info, { width: w, height: h, frames: n }); res(info)
      })
    } else res(info)
  })
}
function missingTool(kind) {
  if (kind === 'image') return TOOLS.magick ? null : 'ImageMagick'
  if (kind === 'video' || kind === 'audio') return TOOLS.ffmpeg ? null : 'FFmpeg'
  if (kind) return TOOLS.soffice ? null : 'LibreOffice'
  return null
}

// ---------- converting ----------
async function convert(file, to, { keepQuality = true } = {}, onProgress = () => {}) {
  const kind = kindOf(file); if (!kind) throw new Error('This file type isn\'t supported yet.')
  const miss = missingTool(kind); if (miss) throw new Error(`${miss} isn't installed, so this file can't be converted.`)
  const out = outPath(file, to)
  if (kind === 'image') await image(file, out, to, keepQuality)
  else if (kind === 'video' || kind === 'audio') await media(file, out, to, keepQuality, onProgress)
  else await office(file, out, to, kind)
  onProgress(1)
  return out
}

async function image(file, out, to, keep) {
  const single = !['gif', 'webp', 'tiff', 'pdf'].includes(to)                  // these keep every frame/page
  const src = single ? `${file}[0]` : file
  const a = [src, '-auto-orient']
  if (['jpg', 'bmp'].includes(to)) a.push('-background', 'white', '-alpha', 'remove', '-alpha', 'off')   // no transparency there
  if (to === 'jpg') a.push('-quality', keep ? '95' : '82', '-sampling-factor', keep ? '4:4:4' : '4:2:0')
  if (to === 'webp') a.push('-quality', keep ? '95' : '80', '-define', 'webp:method=6')
  if (to === 'avif' || to === 'heic') a.push('-quality', keep ? '88' : '60')
  if (to === 'png') a.push('-define', 'png:compression-level=9')
  if (to === 'ico') a.push('-define', 'icon:auto-resize=256,128,64,48,32,16')
  await run(TOOLS.magick, [...a, out])
}

async function media(file, out, to, keep, onProgress) {
  const info = await probe(file), audioOnly = ['mp3', 'wav', 'm4a', 'flac', 'ogg', 'opus', 'aiff'].includes(to)
  const a = ['-y', '-hide_banner', '-i', file, '-map_metadata', '0', '-progress', 'pipe:1', '-nostats']
  if (audioOnly) {
    a.push('-vn', '-map', '0:a:0?')
    a.push(...({
      mp3: ['-c:a', 'libmp3lame', ...(keep ? ['-q:a', '0'] : ['-b:a', '160k'])], wav: ['-c:a', 'pcm_s16le'], aiff: ['-c:a', 'pcm_s16be'],
      m4a: ['-c:a', 'aac', '-b:a', keep ? '256k' : '160k'], flac: ['-c:a', 'flac', '-compression_level', '8'],
      ogg: ['-c:a', 'libvorbis', '-q:a', keep ? '7' : '4'], opus: ['-c:a', 'libopus', '-b:a', keep ? '192k' : '96k'],
    }[to]))
  } else if (to === 'gif') {
    const w = Math.min(info.width || 640, keep ? 960 : 480), fps = Math.min(Math.round(info.fps) || 15, keep ? 20 : 12)
    a.push('-vf', `fps=${fps},scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a`, '-loop', '0')
  } else {
    a.push('-map', '0:v:0', '-map', '0:a?')
    const copyV = keep && ((['mp4', 'mov', 'mkv'].includes(to) && ['h264', 'hevc'].includes(info.vcodec)) || (to === 'webm' && ['vp9', 'av1', 'vp8'].includes(info.vcodec)) || to === 'mkv')
    const copyA = keep && ((['mp4', 'mov', 'mkv'].includes(to) && ['aac', 'mp3', 'alac'].includes(info.acodec)) || (to === 'webm' && ['opus', 'vorbis'].includes(info.acodec)) || to === 'mkv')
    if (to === 'webm') a.push(...(copyV ? ['-c:v', 'copy'] : ['-c:v', 'libvpx-vp9', '-crf', keep ? '24' : '34', '-b:v', '0', '-row-mt', '1']), ...(copyA ? ['-c:a', 'copy'] : ['-c:a', 'libopus', '-b:a', '160k']))
    else if (to === 'avi') a.push('-c:v', 'mpeg4', '-q:v', keep ? '2' : '5', '-c:a', 'libmp3lame', '-q:a', '2')
    else a.push(...(copyV ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-crf', keep ? '17' : '23', '-preset', 'medium', '-pix_fmt', 'yuv420p']),
                ...(copyA ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', keep ? '256k' : '160k']))
    if (to === 'mp4' || to === 'mov') a.push('-movflags', '+faststart')
    if (to === 'mkv') a.push('-map', '0:s?', '-c:s', 'copy')               // keep subtitles too
  }
  a.push(out)
  const dur = info.duration || 0
  await run(TOOLS.ffmpeg, a, line => {
    const m = /^out_time_us=(\d+)/.exec(line) || /^out_time_ms=(\d+)/.exec(line)
    if (m && dur) onProgress(Math.min(0.99, (+m[1] / 1e6) / dur))
  })
}

async function office(file, out, to, kind) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-convert-'))
  const filter = {
    pdf: 'pdf', odt: 'odt', rtf: 'rtf', html: 'html', odp: 'odp', ods: 'ods', png: 'png',
    docx: 'docx:MS Word 2007 XML', txt: 'txt:Text (encoded):UTF8', pptx: 'pptx:Impress MS PowerPoint 2007 XML',
    xlsx: 'xlsx:Calc MS Excel 2007 XML', csv: 'csv:Text - txt - csv (StarCalc):44,34,76,1', jpg: 'jpg',
  }[to]
  // a private profile so it works even while LibreOffice is open
  const profile = 'file:///' + path.join(os.tmpdir(), 'cb-lo-profile').replace(/\\/g, '/')
  const args = [`-env:UserInstallation=${profile}`, '--headless', '--norestore']
  if (kind === 'pdf' && ['docx', 'odt'].includes(to)) args.push('--infilter=writer_pdf_import')
  args.push('--convert-to', filter, '--outdir', tmp, file)
  await run(TOOLS.soffice, args)
  const made = fs.readdirSync(tmp)[0]
  if (!made) throw new Error('LibreOffice did not produce a file for this conversion.')
  fs.copyFileSync(path.join(tmp, made), out)
  fs.rmSync(tmp, { recursive: true, force: true })
}

module.exports = { probe, convert, kindOf, targetsFor, TOOLS }
