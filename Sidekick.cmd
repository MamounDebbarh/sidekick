@echo off
rem GPL-3.0-only with an additional permission: see LICENSE-EXCEPTION.
rem Starts Sidekick. The first start installs what is missing.
cd /d "%~dp0"
if not exist node_modules\transcribe-cpp call npm install || goto failed
if not exist node_modules\electron\dist\electron.exe node node_modules\electron\install.js || goto failed
node scripts\get-models.js || goto failed
start "" node_modules\electron\dist\electron.exe .
exit /b 0
:failed
echo.
echo Sidekick did not start. Read the message above.
pause
