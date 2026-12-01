# Arrow

A little head that lives next to your mouse cursor on Windows, plus an optional local AI helper.

- **Cursor buddy**: a head hangs beside the cursor, swings when you move, settles when you stop, looks around, and reacts with its own personality (shake it, circle it, fling it). Click-through, always on top, works across monitors and above the taskbar.
- **Head Maker**: a collection of heads (3D-engine built, hand-drawn SVG, and real 3D models), switch between them, rename, resize, or build your own: shape, skin, eyes, brows, mouth, hair, caps and hats, glasses, masks, props, and a personality. You can start a head from a picture.
- **AI helper** (off by default, toggle in the Head Maker or the tray): **Alt+Q** dims the screen, you drag over anything, and a local vision model explains it, with answers read aloud.
- **Convert a file** (**Alt+Shift+Q**): photos, video, audio, documents, slides, spreadsheets and PDFs to other formats, keeping the original's quality and layout where the format allows.

## Run it

Needs Windows and Node.js.

```powershell
npm install
npm start
```

`npm install` may skip Electron's download step; if `node_modules\electron\dist\electron.exe` is missing, unzip Electron's cached zip from `%LOCALAPPDATA%\electron\Cache` into that folder and write `electron.exe` into `node_modules\electron\path.txt`.

## Optional tools

| Feature | Needs |
| --- | --- |
| AI helper | [Ollama](https://ollama.com) with a vision model (`qwen3.5:9b` by default, set in `agent.js`) |
| Read answers aloud | A Kokoro-FastAPI server on `127.0.0.1:8880` (start script path set in `agent.js`) |
| Convert photos | ImageMagick |
| Convert video and audio | FFmpeg |
| Convert documents | LibreOffice |

## Files

| File | What it does |
| --- | --- |
| `main.js` | App start, tray, windows, saved settings and head collection |
| `overlay.html/js` | The see-through layer: the buddy, its physics, personalities, and the snip |
| `heads.js` | Head builder for the 3D engine, presets, picture-to-head colours |
| `drawn.js`, `model.js`, `mask3d.js` | Hand-drawn heads, real 3D model heads, the code-built metal mask |
| `maker.html/js` | Head Maker window |
| `agent.js`, `snip.js` | AI helper: hotkey, screen capture, local model, voice |
| `converter.js`, `convert.html/js` | File converter |
| `vendor/` | Bundled avatar engine and three.js (so it runs offline) |
| `models/` | Shrunk 3D meshes (`models/shrink.py` makes them from STL files) |
