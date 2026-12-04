@echo off
setlocal
chcp 65001 >nul
set "NODE_EXE=node.exe"
where node.exe >nul 2>nul
if errorlevel 1 (
    if not exist "%ProgramFiles%\nodejs\node.exe" (
        echo ERROR: Node.js was not found. Install Node.js before running this command.
        if /i not "%~1"=="--no-pause" pause
        exit /b 1
    )
    set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
)
"%NODE_EXE%" "%~dp0frontend\scripts\build-deployment.mjs"
set "RESULT=%ERRORLEVEL%"
echo.
if not "%RESULT%"=="0" echo ERROR: Deployment packaging failed. Check the log above.
if /i not "%~1"=="--no-pause" pause
exit /b %RESULT%
