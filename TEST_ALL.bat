@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 22 LTS first. & pause & exit /b 1)
call npm ci --no-audit --no-fund
call npm ci --prefix 04_FRONTEND_WEB --no-audit --no-fund
call npm run setup:browser
call npm run test:all
set "EXITCODE=%ERRORLEVEL%"
if exist "qa-results\index.html" start "" "%CD%\qa-results\index.html"
echo Exit code: %EXITCODE% - inspect report for FAIL, BLOCKED and NOT_VERIFIED.
pause
exit /b %EXITCODE%
