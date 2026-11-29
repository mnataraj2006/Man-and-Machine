@echo off
cd /d "%~dp0\.."
echo Starting Man ^& Machine ADMS Bridge (Manual Mode)...
echo Dashboard: http://127.0.0.1:8081/dashboard
node src\server.js
pause
