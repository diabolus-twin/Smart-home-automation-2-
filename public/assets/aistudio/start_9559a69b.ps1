$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    py -3 -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.11 or newer, then run this script again.' }
}
& '.\.venv\Scripts\python.exe' -m pip install -r requirements.txt
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
if (-not (Test-Path -LiteralPath 'data\smart_home.db')) {
    & '.\.venv\Scripts\python.exe' manage.py demo
    if ($LASTEXITCODE -ne 0) { throw 'Demo setup failed.' }
}
Write-Host 'API docs: http://127.0.0.1:8000/docs'
Write-Host 'Start the hardware simulator in another terminal: .\.venv\Scripts\python.exe simulator.py'
& '.\.venv\Scripts\python.exe' -m uvicorn app.main:app --host 127.0.0.1 --port 8000
