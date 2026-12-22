@echo off
title Atlas Academy Dashboard
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download it from https://nodejs.org ^(LTS version^), then run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies, this only happens the first time...
  call npm install
)
call npm run dev
pause
