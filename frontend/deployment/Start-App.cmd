@echo off
setlocal
chcp 65001 >nul
set "NODE_EXE=node.exe"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
set "MANAGER=%~dp0app\operations\manage-server.mjs"
if exist "%~dp0deployment-info.json" set "MANAGER=%~dp0operations\manage-server.mjs"
"%NODE_EXE%" "%MANAGER%" start --interactive
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" echo ERROR: Start failed. Check the message and operation log.
pause
exit /b %RESULT%
