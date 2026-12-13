@echo off
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required to run the local OBS overlay.
  pause
  exit /b 1
)
node "%~dp0coyote-obs-server.cjs"
if errorlevel 1 pause
