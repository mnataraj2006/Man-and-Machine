@echo off
setlocal
cd /d "%~dp0"

:: Check for Administrator privileges and auto-elevate via UAC if needed
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Requesting Administrator privileges...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo ============================================================
echo   Man ^& Machine — ADMS Bridge One-Click Installer
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\setup-wizard.ps1"
set EXIT_CODE=%errorlevel%
if %EXIT_CODE% neq 0 (
  echo.
  echo [ERROR] Installation exited with code %EXIT_CODE%.
  pause
  exit /b %EXIT_CODE%
)

echo.
pause
