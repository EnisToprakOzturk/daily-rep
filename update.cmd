@echo off
REM Double-click to update Daily Rep to the newest version.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
pause
