# Arrow Buddy

A little character that lives next to your mouse cursor on Windows, with a private AI helper that runs entirely on your own laptop: snip anything on screen, ask about it, and hear the answer read aloud, by your buddy, **Jarvis** or **Edith**.

Everything runs locally: no accounts, no cloud, nothing leaves your PC.

---

## 1. What it does

| Feature | How you use it | What happens |
| --- | --- | --- |
| **Cursor buddy** | Always on | A head hangs beside your cursor, swings when you move, settles when you stop, looks around and reacts with its own personality (shake it, circle it, fling it). Click-through, always on top, works across monitors. |
| **Head Maker** | Tray icon → Head Maker | Switch between characters, rename, resize, or build your own head (shape, skin, eyes, hair, hats, glasses, props, personality), even from a picture. |
| **AI helper** | Turn it on in the tray or Head Maker, then **Alt+Q** | The screen dims, you drag over anything, your character plays its intro, and a panel opens where you ask about the snip. A local vision model answers in about a second, and the answer is read aloud. |
| **Who answers** | **Buddy / Jarvis / Edith** switch in the panel | Buddy is your character's own helper. **Jarvis** is a polite British AI with dry wit who calls you "sir". **Edith** is a cool tactical AI who calls you "boss". Each has its own voice. |
| **File converter** | **Alt+Shift+Q** | Photos, video, audio, documents, slides, spreadsheets and PDFs to other formats, keeping quality and layout where the format allows. |

## 2. The characters

Each character has its own personality on the cursor and, when you snip, its own entrance and its own panel.

| Character | Snip intro | Panel |
| --- | --- | --- |
| **My Head** (your own head, with diamond earrings) | Zooms in on speed lines, skids to a stop in a puff of dust, flashes a small sparkle off its grin, winks, then tumbles along a trail of stars into the panel's header | **Iced out**: a diamond tennis-chain border with a moving shine, twinkling stones, a faceted diamond Ask button, a platinum shimmer on the title |
| **Fluffy Cloud** | Floats out of your snip, winks, turns a full 360°, goes poof into 3D mist and sparkles | Shaped like a cloud, with thought-bubble dots trailing toward your snip |
| **Claude Buddy** (a real 3D block model) | Builds up line by line, thinks (a spinning ✻, typing dots), gets the idea, spins in 3D and shatters into tumbling 3D pixels | A speech bubble pointing at your snip |
| Joker, Batman, Spider, Rocker, Masked villain | Their own effects (cards, bats, web, lightning, metal shutters) | Their own colours and words |

## 3. How it works

```
Alt+Q ──► main process (agent.js)
            │  captures the screen under the cursor
            ▼
          overlay window (overlay.html + snip.js)
            │  dims the screen, you drag a box
            │  your character plays its intro (reveal.js, reveal3d.js)
            │  the panel opens, you type a question
            ▼
          agent.js ──► Ollama (qwen3.5:9b, on your GPU)   ──► answer streams back into the panel
                  └──► Kokoro (text-to-speech, on your CPU) ──► each sentence is spoken as it arrives
```

- **Speed**: when you turn the AI helper on, the model is loaded onto the GPU and warmed up with a tiny practice image in the background (about 20 s, once). After that, replies start in under a second. The model stays loaded until you turn the helper off, which frees the GPU again.
- **Voice**: the voice server starts with the helper too. The first clause of an answer is spoken as soon as it arrives; the rest is prepared while it plays.
- **Off means off**: with the helper off there is no hotkey, no model on the GPU and no voice server running.

### How the local models work

Arrow Buddy uses two AI models, and both run on your own laptop. No internet connection or API key is needed once they are downloaded.

**1. The vision-language model: Qwen 3.5 9B, served by Ollama**

- **What it is.** A 9-billion-parameter language model that can also read images. It turns a picture plus a question into an answer, word by word.
- **Where it runs.** [Ollama](https://ollama.com) is a small local server (`127.0.0.1:11434`) that keeps the model's weights in your graphics card's memory and runs it there. The weights are quantized, stored at about 4 bits per number instead of 16, so the 9B model fits in roughly 6–7 GB of video memory with little loss in quality.
- **What happens when you ask.**
  1. Arrow Buddy cuts out the part of the screen you snipped and sends it to Ollama as a PNG, along with your question and the persona's instructions (Buddy, Jarvis or Edith).
  2. The model's vision encoder splits the image into small patches and turns each one into a vector the language model can read, like extra words placed in front of your question.
  3. The language model predicts the answer one token (word piece) at a time. Each new token is sent back to Arrow Buddy the moment it is made (`stream: true`), which is why the text types itself out.
- **Settings Arrow Buddy uses.**
  - `think: false` skips the model's hidden reasoning step, for speed.
  - `temperature: 0.3` keeps answers focused rather than creative.
  - A 4096-token context holds the image and question.
  - Answers are capped at about 350 tokens, or 900 when you ask it to explain in detail.
- **Why the first answer used to be slow.** Loading the model into video memory takes about 11 s, and the first image sets up the vision part, which takes about another 24 s. So when you turn the helper on, Arrow Buddy loads the model and runs it once on a tiny blank image in the background. It also tells Ollama to keep the model loaded (`keep_alive: -1`). After that, the first words come back in about 0.6 s. Turning the helper off unloads the model and frees the GPU.

**2. The voice model: Kokoro 82M, served by Kokoro-FastAPI**

- **What it is.** A small (82-million-parameter) text-to-speech model that turns text into natural-sounding speech.
- **Where it runs.** On the processor (CPU) instead of the graphics card, so it never competes with the vision model for video memory. It runs as a local server at `127.0.0.1:8880`, using the same request format as OpenAI's speech API (`/v1/audio/speech`).
- **How it speaks.** First eSpeak NG turns the text into phonemes, the sounds to pronounce. Kokoro then turns those phonemes into audio in the chosen voice: Bella for Buddy, George for Jarvis, Emma for Edith.
- **Speaking while the answer is still being written.** Arrow Buddy does not wait for the whole answer. As soon as the first clause arrives (about 24 characters or more, up to a comma or full stop), it is sent to Kokoro and played. Each next sentence is turned into speech while the one before it is still playing.

**Privacy.** Both servers listen only on `127.0.0.1`, so other devices cannot reach them, and your screenshots and questions never leave your PC.

## 4. Everything to download

Everything is free. Only the first two are required; the rest switch on the AI helper, the voice and the file converter.

| What | Needed for | Download |
| --- | --- | --- |
| **Git** | Getting the code | https://git-scm.com/download/win |
| **Node.js** (LTS) | Running the app | https://nodejs.org |
| **Ollama** | Running the AI model on your GPU | https://ollama.com/download |
| **Qwen 3.5 9B** (vision model, about 6–7 GB) | Reading your snips and answering | https://ollama.com/library/qwen3.5. Download with `ollama pull qwen3.5:9b` |
| **Kokoro-FastAPI** | The local voice server | https://github.com/remsky/Kokoro-FastAPI |
| **Kokoro 82M** (voice model, about 330 MB) | Turning answers into speech | https://huggingface.co/hexgrad/Kokoro-82M. Kokoro-FastAPI's download script fetches it for you |
| **eSpeak NG** | Turning text into sounds for Kokoro | https://github.com/espeak-ng/espeak-ng/releases |
| **uv** (Python manager) | Installing Kokoro's Python | https://docs.astral.sh/uv/getting-started/installation/ |
| **FFmpeg** | Converting video and audio | https://ffmpeg.org/download.html, or `winget install Gyan.FFmpeg` |
| **ImageMagick** | Converting photos | https://imagemagick.org/script/download.php, or `winget install ImageMagick.ImageMagick` |
| **LibreOffice** | Converting documents, slides and spreadsheets | https://www.libreoffice.org/download/, or `winget install TheDocumentFoundation.LibreOffice` |

`npm install` installs these into the project for you, so you don't download them yourself:

- [Electron](https://www.electronjs.org), the desktop app shell
- [three.js](https://threejs.org), used for the 3D effects and heads
- [@bible-strong/avatar-web](https://www.npmjs.com/package/@bible-strong/avatar-web), the avatar engine that draws the heads

**GPU tip:** an NVIDIA card with 8 GB of video memory runs the model comfortably. With less, Ollama shares the work with your processor, which still works but answers more slowly. To use a smaller model, `ollama pull` a different one and change `MODEL` in `agent.js` (for example `qwen3.5:4b`, if your Ollama version offers it).

## 5. Install

Needs **Windows** and **Node.js**. For the AI helper, an **NVIDIA GPU with 8 GB** is comfortable.

```powershell
git clone https://github.com/ahad2-0-9/Arrow.Buddy.git
cd Arrow.Buddy
npm install
npm start
```

If Arrow Buddy does not open: newer npm versions skip Electron's download step. If `node_modules\electron\dist\electron.exe` is missing, unzip Electron's cached zip from `%LOCALAPPDATA%\electron\Cache` into `node_modules\electron\dist` and write `electron.exe` into `node_modules\electron\path.txt`.

**Start with Windows**: put a shortcut to `Start Arrow Buddy.vbs` in your Startup folder (Win+R → `shell:startup`). It starts Arrow Buddy without a console window; quit from the tray icon.

### The AI helper (optional)

1. Install [Ollama](https://ollama.com), then download the vision model:
   ```powershell
   ollama pull qwen3.5:9b
   ```
2. Turn the AI helper on from the tray icon or the Head Maker, and press **Alt+Q**.

The model is set in `agent.js` (`MODEL`).

### Voice replies (optional)

Answers are read aloud by [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI), a local text-to-speech server.

1. Install [eSpeak NG](https://github.com/espeak-ng/espeak-ng/releases) and [uv](https://docs.astral.sh/uv/).
2. Get Kokoro and its voice model (CPU build, so the GPU stays free for the AI):
   ```powershell
   git clone --depth 1 https://github.com/remsky/Kokoro-FastAPI.git $HOME\Desktop\Kokoro-FastAPI
   cd $HOME\Desktop\Kokoro-FastAPI
   uv venv --python 3.12
   uv pip install -e ".[cpu]"
   .\.venv\Scripts\python.exe docker/scripts/download_model.py --output api/src/models/v1_0
   ```
3. Copy `scripts\kokoro.ps1` from this repo into that Kokoro folder.
4. Point `KOKORO_START` in `agent.js` at it (by default it looks in `Desktop\Kokoro-FastAPI` inside your user folder).

Arrow Buddy starts and stops the voice server by itself. It listens only on your own PC (`127.0.0.1:8880`).

| Who answers | Kokoro voice |
| --- | --- |
| Buddy | `af_bella` |
| Jarvis | `bm_george` |
| Edith | `bf_emma` |

### File converter (optional)

| To convert | Install |
| --- | --- |
| Photos | ImageMagick (`winget install ImageMagick.ImageMagick`) |
| Video and audio | FFmpeg (`winget install Gyan.FFmpeg`) |
| Documents, slides, spreadsheets | LibreOffice (`winget install TheDocumentFoundation.LibreOffice`) |

## 6. Hotkeys

| Keys | Does |
| --- | --- |
| **Alt+Q** | Snip and ask (when the AI helper is on) |
| **Alt+Shift+Q** | Convert a file |
| **Enter** / **Shift+Enter** | Ask / new line, in the panel |
| **Esc** | Close the snip |

## 7. Files

| File | What it does |
| --- | --- |
| `main.js` | App start, tray, windows, saved settings and the head collection |
| `overlay.html`, `overlay.js` | The see-through layer: the buddy, its physics and personalities, and the snip panel |
| `snip.js` | The snip: drawing the selection, the panel, per-character looks, Buddy/Jarvis/Edith, streaming answers and voice |
| `reveal.js` | Each character's snip intro and panel entrance |
| `reveal3d.js` | The 3D effects (three.js): cloud mist, Claude's pixel shatter, confetti |
| `agent.js` | AI helper: hotkey, screen capture, Ollama, warm-up, personas, Kokoro voice |
| `heads.js` | Head builder for the avatar engine, presets, picture-to-head colours |
| `drawn.js`, `model.js`, `mask3d.js` | Hand-drawn heads, real 3D heads (Batman 3D, Claude), the code-built metal mask |
| `maker.html`, `maker.js` | Head Maker window |
| `converter.js`, `convert.html`, `convert.js` | File converter |
| `scripts/kokoro.ps1` | Starts the Kokoro voice server on your PC |
| `vendor/` | Bundled avatar engine and three.js, so it runs offline (`npm run vendor:three` rebuilds three.js) |
| `models/` | Shrunk 3D meshes (`models/shrink.py` makes them from STL files) |
