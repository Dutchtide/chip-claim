@echo off
rem Starts Chip claim in practice mode: a pretend registry, chip and wallet.
rem Nothing is real and nothing costs money. Keep this window open while you use it.
cd /d "%~dp0"
title Chip claim practice - keep this window open
if not exist node_modules (
  echo First start: fetching what the page needs. This takes a minute.
  call npm install
)
start "" /min cmd /c "ping -n 8 127.0.0.1 >nul & start http://localhost:4173/?practice"
echo.
echo Practice mode is starting. Your browser opens in a few seconds.
echo Keep this window open. Close it when you are done.
echo.
node scripts\demo.mjs
echo.
echo The page stopped. If it says the address is already in use, close the other Chip claim window first.
pause
