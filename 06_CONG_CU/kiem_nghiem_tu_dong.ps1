# HRPayroll - Kiem nghiem tu dong 1 cham (Windows 10/11). Khong ket noi Supabase/Netlify that, khong dung du lieu that.
# Tu cai Node.js LTS (qua winget) neu thieu, cai thu vien, chay toan bo kiem thu (ca PostgreSQL 17 tam thoi), dong goi ket qua.
$ErrorActionPreference = 'Continue'
# Script nam trong 06_CONG_CU; moi lenh chay tu thu muc goc du an.
$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $ProjectRoot
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
New-Item -ItemType Directory -Force -Path 'qa-results' | Out-Null
$log = Join-Path $ProjectRoot "qa-results\autorun_$stamp.log"
Start-Transcript -Path $log -Force | Out-Null
function Step($t) { Write-Host ""; Write-Host "==== $t ====" -ForegroundColor Cyan }
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
function NodeMajor { try { $v = (& node -v) 2>$null; if ($v -match '^v(\d+)') { return [int]$Matches[1] } } catch {} ; return 0 }

Step '1/5 Kiem tra Node.js (can ban 22 tro len)'
if ((NodeMajor) -lt 22) {
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Host 'Dang cai Node.js LTS bang winget (co the hien hop thoai xin quyen, hay chon Yes)...'
    winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements --silent
    Refresh-Path
  }
  if ((NodeMajor) -lt 22) {
    Write-Host 'KHONG cai duoc Node.js tu dong. Hay tai Node.js 22 LTS tai https://nodejs.org roi chay lai file nay.' -ForegroundColor Red
    Start-Process 'https://nodejs.org/en/download'; Stop-Transcript | Out-Null; Read-Host 'Nhan Enter de dong'; exit 1
  }
}
Write-Host ("Node.js " + (& node -v) + " / npm " + (& npm -v))

Step '2/5 Cai thu vien backend (postgres driver + PostgreSQL 17 nhung, ~100 MB lan dau)'
& npm install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Write-Host 'npm install loi - kiem tra Internet/proxy.' -ForegroundColor Red }

Step '3/5 Cai thu vien frontend'
& npm ci --prefix 04_FRONTEND_WEB --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Write-Host 'npm ci loi, thu npm install...' -ForegroundColor Yellow; & npm install --prefix 04_FRONTEND_WEB --no-audit --no-fund }

Step '4/5 Chay kiem nghiem (khoang 2-5 phut)'
# PostgreSQL can thu muc ASCII; dung C:\hrp-qa-tmp neu tao duoc, neu khong thi dung TEMP.
try { $pgDir = Join-Path $env:SystemDrive 'hrp-qa-tmp' -ErrorAction Stop; New-Item -ItemType Directory -Force -Path $pgDir -ErrorAction Stop | Out-Null; $env:HRP_PG_DIR = $pgDir } catch { Write-Host 'Dung thu muc TEMP cho PostgreSQL tam.' }
# Neu Docker dang chay san thi dung container postgres:17; neu khong thi dung PostgreSQL nhung (khong can Docker).
$container = $null
if (Get-Command docker -ErrorAction SilentlyContinue) {
  & docker info *> $null
  if ($LASTEXITCODE -eq 0) {
    $port = Get-Random -Minimum 56000 -Maximum 58000; $container = "hrp-qa-$stamp"
    & docker run -d --rm --name $container -e POSTGRES_PASSWORD=qa-only -p "127.0.0.1:${port}:5432" postgres:17 | Out-Null
    if ($LASTEXITCODE -eq 0) {
      for ($i = 0; $i -lt 60; $i++) { & docker exec $container pg_isready -U postgres *> $null; if ($LASTEXITCODE -eq 0) { break }; Start-Sleep 1 }
      $env:HRP_TEST_DATABASE_URL = "postgres://postgres:qa-only@127.0.0.1:$port/postgres"; Write-Host "Dung Docker container $container"
    } else { $container = $null }
  }
}
if (-not $container) { Write-Host 'Dung PostgreSQL 17 nhung (khong can Docker). Neu Windows Firewall hoi, co the chon Cancel - chi dung 127.0.0.1.' }
& node 05_KIEM_THU/chay_tat_ca.mjs
$qaExit = $LASTEXITCODE
if ($container) { & docker stop $container *> $null }
if ($env:HRP_PG_DIR) { Remove-Item -Recurse -Force -LiteralPath $env:HRP_PG_DIR -ErrorAction SilentlyContinue }

Step '5/5 Tong hop ket qua'
$failed = @(); $notVerified = @()
try {
  $summary = Get-Content -Raw -Encoding UTF8 'qa-results\summary.json' | ConvertFrom-Json
  foreach ($c in $summary.checks) {
    $color = switch ($c.status) { 'PASS' {'Green'} 'FAIL' {'Red'} 'INFO' {'Gray'} default {'Yellow'} }
    Write-Host ("[{0,-12}] {1}" -f $c.status, $c.name) -ForegroundColor $color
    if ($c.status -eq 'FAIL') { $failed += $c.name }; if ($c.status -eq 'NOT_VERIFIED') { $notVerified += $c.name }
  }
} catch { $failed += 'Khong doc duoc qa-results\summary.json' }
Stop-Transcript | Out-Null
$zip = Join-Path $ProjectRoot "KET_QUA_KIEM_NGHIEM_$stamp.zip"
Compress-Archive -Path 'qa-results\*' -DestinationPath $zip -Force
Write-Host ""
if ($failed.Count -eq 0) {
  Write-Host 'KET QUA: TAT CA KIEM TRA TU DONG DEU DAT (PASS).' -ForegroundColor Green
  Write-Host ("Con {0} muc NOT_VERIFIED can kiem chung thu cong/moi truong that (xem bang tren)." -f $notVerified.Count) -ForegroundColor Yellow
} else {
  Write-Host ("KET QUA: CO {0} MUC LOI: {1}" -f $failed.Count, ($failed -join '; ')) -ForegroundColor Red
}
Write-Host "File ket qua: $zip  -> gui file nay cho Claude neu co loi." -ForegroundColor Cyan
try { Start-Process explorer.exe "/select,`"$zip`"" -ErrorAction Stop } catch {}
Read-Host 'Nhan Enter de dong'
exit ([int]($failed.Count -gt 0))
