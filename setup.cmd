@echo off
REM Double-click to install, repair or update Daily Rep. Safe to run any time.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0backend\scripts\setup.ps1" %*
pause
