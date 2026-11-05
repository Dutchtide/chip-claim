@echo off
rem Starts Chip claim on this computer and opens it in your browser.
rem Keep this window open while you use the page. Close it to stop.
cd /d "%~dp0"
title Chip claim - keep this window open
if not exist node_modules (
  echo First start: fetching what the page needs. This takes a minute.
  call npm install
)
start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:4173"
echo.
echo Chip claim is running at http://localhost:4173
echo Keep this window open. Close it when you are done.
echo.
node scripts\serve.mjs
echo.
echo The page stopped. If it says the address is already in use, Chip claim is already running in another window: just use your browser.
pause
