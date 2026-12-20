@echo off
setlocal DisableDelayedExpansion
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.16 or newer, then run Install-Codex.cmd again.
  pause
  exit /b 1
)
node.exe "%~dp0scripts\install-codex.mjs"
set "result=%errorlevel%"
pause
exit /b %result%
