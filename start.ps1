# Starts EmberAI at http://127.0.0.1:8000 (installs and builds whatever is missing)
$ErrorActionPreference = 'Stop'
$python = "$PSScriptRoot\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
  python -m venv "$PSScriptRoot\backend\.venv"
  & $python -m pip install -r "$PSScriptRoot\backend\requirements.txt"
}
if (-not (Test-Path "$PSScriptRoot\frontend\dist")) {
  Push-Location "$PSScriptRoot\frontend"
  try { npm install; npm run build } finally { Pop-Location }
}
Start-Process 'http://127.0.0.1:8000'
& $python -m uvicorn main:app --app-dir "$PSScriptRoot\backend" --port 8000
