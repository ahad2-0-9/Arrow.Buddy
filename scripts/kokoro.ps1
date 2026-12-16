# Starts the Kokoro voice server for Arrow (CPU, localhost only, port 8880)
Set-Location $PSScriptRoot
$env:PHONEMIZER_ESPEAK_LIBRARY = "C:\Program Files\eSpeak NG\libespeak-ng.dll"
$env:PYTHONUTF8 = 1
$env:PROJECT_ROOT = "$PSScriptRoot"
$env:USE_GPU = "false"
$env:PYTHONPATH = "$PSScriptRoot;$PSScriptRoot/api"
$env:MODEL_DIR = "src/models"
$env:VOICES_DIR = "src/voices/v1_0"
$env:WEB_PLAYER_PATH = "$PSScriptRoot/web"
& "$PSScriptRoot\.venv\Scripts\python.exe" -m uvicorn api.src.main:app --host 127.0.0.1 --port 8880
