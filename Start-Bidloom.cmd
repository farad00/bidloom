@echo off
setlocal
cd /d "%~dp0"
node check-veil.mjs
if not errorlevel 1 (
    start "" "http://localhost:4193/"
    exit /b 0
)
echo Keep this window open for live updates to Bidloom. Press Ctrl+C to stop.
call npm.cmd run dev -- --strictPort --open
if errorlevel 1 pause
