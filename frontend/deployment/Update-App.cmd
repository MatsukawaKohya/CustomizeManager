@echo off
setlocal
chcp 65001 >nul
set "NODE_EXE=node.exe"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
"%NODE_EXE%" "%~dp0operations\manage-server.mjs" update --interactive
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo ERROR: Update failed. Check the message and operation log.
pause
exit /b %RESULT%
