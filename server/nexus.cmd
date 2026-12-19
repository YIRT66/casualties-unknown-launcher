@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0nexus.ps1"
pause
