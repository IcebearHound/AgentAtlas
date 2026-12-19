@echo off
setlocal DisableDelayedExpansion
set "target=%~f1"
set "attributes=%~a1-"
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.16+ is required. You can also open dist\AgentAtlas.html offline.
  pause
  exit /b 1
)
if not exist dist\server.cjs (
  echo Run npm ci and npm run build first.
  pause
  exit /b 1
)
if not defined target goto default
if "%target:~-1%"=="\" set "target=%target%."
if /i "%attributes:~0,1%"=="d" (
  node dist\server.cjs --project "%target%" --open
) else (
  node dist\server.cjs --trace "%target%" --open
)
goto done
:default
node dist\server.cjs --open
:done
if errorlevel 1 pause
endlocal
