@echo off
setlocal
cd /d "%~dp0"
node tools\dev.mjs
if errorlevel 1 pause
