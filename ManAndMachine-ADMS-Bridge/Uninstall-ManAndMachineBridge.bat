@echo off
setlocal
cd /d "%~dp0"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Requesting Administrator privileges...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo ============================================================
echo   Man ^& Machine — ADMS Bridge Uninstaller
echo ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\uninstall-service.ps1"

:: Remove Desktop shortcuts if present
set DESKTOP=%USERPROFILE%\Desktop
del /f /q "%DESKTOP%\Man & Machine Bridge Dashboard.url" 2>nul
del /f /q "%DESKTOP%\Start ADMS Bridge.lnk" 2>nul
del /f /q "%DESKTOP%\Stop ADMS Bridge.lnk" 2>nul
del /f /q "%DESKTOP%\Restart ADMS Bridge.lnk" 2>nul

:: Remove Windows Firewall rule
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetFirewallRule -DisplayName 'ManAndMachine-ADMS-Bridge-TCP-*' -ErrorAction SilentlyContinue | Remove-NetFirewallRule" 2>nul

echo.
echo Bridge service, firewall rule, and Desktop shortcuts removed.
echo NOTE: .env and data\bridge.sqlite were preserved for safety/migration.
pause
