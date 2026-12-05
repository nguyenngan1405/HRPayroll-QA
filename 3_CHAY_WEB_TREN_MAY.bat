@echo off
chcp 65001 >nul
cd /d "%~dp0"
REM Nhap dup: chay toan bo HRPayroll tren may (PostgreSQL + API + giao dien), mo trinh duyet. Dung: Ctrl+C.
where node >nul 2>&1 || (echo [LOI] Chua co Node.js. Chay 1_CHAY_KIEM_NGHIEM.bat mot lan de tu cai, hoac tai https://nodejs.org & pause & exit /b 1)
node 06_CONG_CU\chay_fullstack.mjs %*
pause
