const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('buddy', {
  // overlay
  onCursor: fn => ipcRenderer.on('cursor', (_e, p) => fn(p)),
  onSettings: fn => ipcRenderer.on('settings', (_e, s) => fn(s)),
  onHead: fn => ipcRenderer.on('head', (_e, h) => fn(h)),
  onMode: fn => ipcRenderer.on('buddy:mode', (_e, m) => fn(m)),   // listen | think | fly | done | oops | null
  onTalk: fn => ipcRenderer.on('buddy:talk', (_e, on) => fn(on)),  // the voice is playing: flap the mouth
  ask: {
    send: t => ipcRenderer.invoke('ask:send', t),
    stop: () => ipcRenderer.invoke('ask:stop'),
    onOpen: fn => ipcRenderer.on('ask:open', () => fn()),
    onHide: fn => ipcRenderer.on('ask:hide', () => fn()),
    onBackdrop: fn => ipcRenderer.on('ask:backdrop', (_e, url) => fn(url)),   // the screen behind the bar, for the frosted glass
    onEar: fn => ipcRenderer.on('ask:ear', (_e, d) => fn(d)),
    onSent: fn => ipcRenderer.on('ask:sent', (_e, t) => fn(t)),
    typing: () => ipcRenderer.invoke('ask:typing'),
    listen: () => ipcRenderer.invoke('ask:listen'),
    onStatus: fn => ipcRenderer.on('ask:status', (_e, t) => fn(t)),
    onChunk: fn => ipcRenderer.on('ask:chunk', (_e, t) => fn(t)),
    onDone: fn => ipcRenderer.on('ask:done', (_e, t) => fn(t)),
    onError: fn => ipcRenderer.on('ask:error', (_e, t) => fn(t)),
  },
  log: msg => ipcRenderer.send('log', String(msg)),
  size: {
    get: () => ipcRenderer.invoke('size:get'),
    set: px => ipcRenderer.invoke('size:set', px),
    onChange: fn => ipcRenderer.on('size', (_e, px) => fn(px)),
  },
  // head maker
  heads: {
    get: () => ipcRenderer.invoke('heads:get'),
    save: head => ipcRenderer.invoke('heads:save', head),
    rename: (id, name) => ipcRenderer.invoke('heads:rename', id, name),
    remove: id => ipcRenderer.invoke('heads:delete', id),
    activate: id => ipcRenderer.invoke('heads:activate', id),
    onChange: fn => ipcRenderer.on('heads', (_e, s) => fn(s)),
    scale: (id, k) => ipcRenderer.invoke('heads:scale', id, k),
  },
  // the AI helper switch
  ai: {
    get: () => ipcRenderer.invoke('ai:get'),
    set: on => ipcRenderer.invoke('ai:set', on),
    onChange: fn => ipcRenderer.on('ai', (_e, on) => fn(on)),
  },
  // file converter (convert.html)
  convert: {
    pick: () => ipcRenderer.invoke('convert:pick'),
    probe: p => ipcRenderer.invoke('convert:probe', p),
    run: (p, to, opts) => ipcRenderer.invoke('convert:run', p, to, opts),
    show: p => ipcRenderer.invoke('convert:show', p),
    open: p => ipcRenderer.invoke('convert:open', p),
    pathOf: file => webUtils.getPathForFile(file),
    onProgress: fn => ipcRenderer.on('convert:progress', (_e, v) => fn(v)),
    onFile: fn => ipcRenderer.on('convert:file', (_e, p) => fn(p)),
  },
  // snip & ask (snip.html)
  snip: {
    onStart: fn => ipcRenderer.on('snip:start', (_e, d) => fn(d)),
    onPrepare: fn => ipcRenderer.on('snip:prepare', () => fn()),
    onEnd: fn => ipcRenderer.on('snip:end', () => fn()),
    head: () => ipcRenderer.invoke('snip:head'),
    select: r => ipcRenderer.invoke('snip:select', r),
    ask: q => ipcRenderer.invoke('snip:ask', q),
    stop: () => ipcRenderer.invoke('snip:stop'),
    close: () => ipcRenderer.invoke('snip:close'),
    copyText: t => ipcRenderer.invoke('snip:copyText', t),
    copyImage: () => ipcRenderer.invoke('snip:copyImage'),
    speak: t => ipcRenderer.invoke('snip:speak', t),
    persona: p => ipcRenderer.invoke('snip:persona', p),
    speakCancel: () => ipcRenderer.invoke('snip:speakCancel'),
    onChunk: fn => ipcRenderer.on('agent:chunk', (_e, t) => fn(t)),
    onDone: fn => ipcRenderer.on('agent:done', (_e, t) => fn(t)),
    onError: fn => ipcRenderer.on('agent:error', (_e, t) => fn(t)),
  },
})
