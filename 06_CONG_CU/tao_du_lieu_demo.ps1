# Run in project root on Windows. Password entered privately and not written to files.
$ErrorActionPreference='Stop'
Set-Location -Path (Split-Path -Parent $PSScriptRoot)  # thu muc goc du an
Write-Host 'HRPayroll - Supabase DEMO ONLY' -ForegroundColor Yellow
Write-Host 'WARNING: Ensure you use a separate NEW demo database, NOT production.' -ForegroundColor Yellow
$confirm=Read-Host 'Nhap DEMO de tiep tuc'
if ($confirm -cne 'DEMO') { Write-Host 'Da huy.'; exit 1 }
$secured=Read-Host 'Dan PostgreSQL Transaction Pooler URI (an khi nhap)' -AsSecureString
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secured)
try {
  $env:SUPABASE_DATABASE_URL=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  & node .\06_CONG_CU\tao_du_lieu_demo.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Khoi tao demo that bai' }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Item Env:SUPABASE_DATABASE_URL -ErrorAction SilentlyContinue
}
