@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" -Start
set "setupExit=%ERRORLEVEL%"
echo.
pause
exit /b %setupExit%
