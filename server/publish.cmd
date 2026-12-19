@echo off
cd /d "%~dp0"
chcp 65001 >nul
if exist "runtime\node.exe" (
  "runtime\node.exe" publish.mjs %*
) else (
  node publish.mjs %*
)
