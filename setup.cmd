@echo off
REM Double-click to set up Daily Rep on this PC. Safe to run again.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
pause
