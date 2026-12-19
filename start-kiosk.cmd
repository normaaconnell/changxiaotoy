@echo off
cd /d "%~dp0"
if not exist "venv\Scripts\python.exe" (
  echo Missing venv. See README.md.
  pause
  exit /b 1
)
"venv\Scripts\python.exe" -X utf8 -B kiosk.py %*
if errorlevel 1 pause
