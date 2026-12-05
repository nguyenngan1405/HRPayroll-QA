@echo off
setlocal
cd /d "%~dp0"
echo === HRPAYROLL - TRIEN KHAI NETLIFY (Frontend + API) + SUPABASE ===
echo Yeu cau: da sao luu va chay 02_CO_SO_DU_LIEU\install.sql (chay lai an toan; KHONG chay migrations\20261127 da ngung dung); ENV Functions da nhap; netlify link thanh cong.
echo Nen deploy ban thu truoc: netlify deploy --no-build, kiem tra /api/health schema_ready=true roi moi deploy --prod.
where node >nul 2>&1 || (echo [LOI] Chua cai Node.js & exit /b 1)
where netlify >nul 2>&1 || (echo [LOI] Chua cai netlify-cli: npm install -g netlify-cli & exit /b 1)
call npm install --no-audit --no-fund || exit /b 1
call npm ci --prefix 04_FRONTEND_WEB --no-audit --no-fund || exit /b 1
call npm run test:offline || exit /b 1
call npm run test:srs || exit /b 1
call npm run build || exit /b 1
call netlify deploy --prod --no-build || exit /b 1
echo [OK] Frontend + Netlify Functions da duoc deploy. Kiem tra /api/health: HTTP 200, schema_ready=true, schema_version=005-regular-run-index.
pause
