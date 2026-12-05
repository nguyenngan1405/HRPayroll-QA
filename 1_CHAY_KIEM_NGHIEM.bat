@echo off
chcp 65001 >nul
cd /d "%~dp0"
REM Nhap dup: tu cai Node.js + thu vien, chay toan bo kiem thu (ca PostgreSQL that tam thoi), tao KET_QUA_KIEM_NGHIEM_*.zip
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0\06_CONG_CU\kiem_nghiem_tu_dong.ps1"
exit /b %ERRORLEVEL%
