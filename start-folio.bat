@echo off
setlocal EnableExtensions
title Folio - AI Notes and Tasks

cd /d "%~dp0" || (
  echo [ERROR] Could not open the Folio folder.
  pause
  exit /b 1
)

where node >nul 2>&1 || (
  echo [ERROR] Node.js is not installed or is not available on PATH.
  echo Install Node.js 20.19 or newer, then run this file again.
  pause
  exit /b 1
)

node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit((major===20?minor>=19:major>=22&&major<=25)?0:1)" >nul 2>&1 || (
  echo [ERROR] Node.js 20.19 or newer on a supported release (20, 22-25) is required.
  echo Current version: node
  node --version
  pause
  exit /b 1
)

where npm >nul 2>&1 || (
  echo [ERROR] npm is not installed or is not available on PATH.
  pause
  exit /b 1
)

where powershell >nul 2>&1 || (
  echo [ERROR] Windows PowerShell is not available.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\configure-env.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] Setup was cancelled or the local configuration is invalid.
  pause
  exit /b 1
)

set "FOLIO_BACKEND_PORT=3002"
if exist ".env" for /f "usebackq tokens=1,* delims==" %%A in (".env") do if "%%A"=="PORT" set "FOLIO_BACKEND_PORT=%%B"

if not exist "node_modules\concurrently" (
  echo [SETUP] Installing Folio dependencies. This may take a few minutes...
  call npm run install:all
  if errorlevel 1 (
    echo [ERROR] Dependency installation failed.
    pause
    exit /b 1
  )
)

if not exist "server\node_modules\better-sqlite3" (
  echo [SETUP] Installing server dependencies...
  call npm --prefix server install
  if errorlevel 1 (
    echo [ERROR] Server dependency installation failed.
    pause
    exit /b 1
  )
)

if not exist "client\node_modules\vite" (
  echo [SETUP] Installing client dependencies...
  call npm --prefix client install
  if errorlevel 1 (
    echo [ERROR] Client dependency installation failed.
    pause
    exit /b 1
  )
)

if not defined FOLIO_NO_BROWSER (
  start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 4; Start-Process 'http://localhost:5173'"
)

echo.
echo Starting Folio...
echo Frontend: http://localhost:5173
echo Backend:  http://127.0.0.1:%FOLIO_BACKEND_PORT%
echo Press Ctrl+C to stop.
echo.

call npm run dev
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo Folio stopped with exit code %EXIT_CODE%.
) else (
  echo Folio stopped.
)
pause
exit /b %EXIT_CODE%
