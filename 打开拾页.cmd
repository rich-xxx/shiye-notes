@echo off
setlocal
cd /d "%~dp0"

if not exist "%~dp0index.html" (
  echo index.html was not found.
  pause
  exit /b 1
)

start "" "%~dp0index.html"
endlocal
