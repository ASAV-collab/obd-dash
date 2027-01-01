@echo off
REM Starts OBD Dash on this computer at http://localhost:8000
REM Needs Python (python.org). Leave this window open while you use the app.
cd /d "%~dp0"
python serve.py
if errorlevel 1 (
  echo.
  echo Python was not found. Install it from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during setup.
  pause
)
