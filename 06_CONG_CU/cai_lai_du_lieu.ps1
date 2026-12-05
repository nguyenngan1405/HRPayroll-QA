# HRPayroll - XOA TOAN BO du lieu tren Supabase va cai lai CSDL + du lieu demo. KHONG HOAN TAC DUOC.
$ErrorActionPreference = 'Stop'
Set-Location -Path (Split-Path -Parent $PSScriptRoot)  # thu muc goc du an
Write-Host ''
Write-Host '=== HRPAYROLL - XOA VA CAI LAI DU LIEU ===' -ForegroundColor Yellow
Write-Host 'Se XOA toan bo bang hrp_* (nhan vien, tai khoan, cham cong, bang luong, nhat ky...) roi tao lai du lieu demo.' -ForegroundColor Yellow
Write-Host 'KHONG HOAN TAC DUOC. Chi dung cho CSDL DEMO. Nen sao luu tren Supabase truoc (Database > Backups).' -ForegroundColor Red
Write-Host ''
if (-not (Test-Path 'node_modules\postgres')) { Write-Host 'Cai thu vien...'; & npm install --no-audit --no-fund; if ($LASTEXITCODE -ne 0) { throw 'npm install that bai' } }
$confirm = Read-Host 'Go chinh xac  XOA TOAN BO  de tiep tuc'
if ($confirm -cne 'XOA TOAN BO') { Write-Host 'Da huy, khong thay doi gi.'; exit 1 }
$secured = Read-Host 'Dan Supabase Transaction Pooler URI (cong 6543, an khi nhap)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secured)
try {
  $env:SUPABASE_DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  $env:HRP_CONFIRM_RESET = 'XOA TOAN BO'
  & node .\06_CONG_CU\cai_lai_du_lieu.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Cai lai du lieu that bai (xem loi phia tren)' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:SUPABASE_DATABASE_URL, Env:HRP_CONFIRM_RESET -ErrorAction SilentlyContinue
}
