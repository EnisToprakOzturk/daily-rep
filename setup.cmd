@echo off
REM Double-click to install, repair or update Daily Rep. Safe to run any time.
REM WHY one block: cmd reads a .cmd file line by line while running it, so when git pull rewrites this file,
REM the following lines would be read at old byte offsets. A block is read whole before anything runs.
(
  REM Pull before PowerShell loads setup.ps1, so this run already uses the newest setup.
  if exist "%~dp0.git" (
    where git >nul 2>nul && (
      echo Getting the newest version...
      git -C "%~dp0." pull --ff-only || echo Couldn't download the newest version, carrying on with this one.
    )
  )
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\setup.ps1" %*
  pause
  exit /b
)
