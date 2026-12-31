# Saves the production connection string, encrypted, so backup-db.ps1 can run
# without asking for it. Run it yourself, once, and again if the password changes.
#
# Paste: Supabase dashboard, Connect, "Session pooler" (port 5432), with your
# database password in place of [YOUR-PASSWORD]. It tests the login before saving.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\save-db-login.ps1
#         add -Forget to delete the saved login

param([securestring]$Url, [switch]$Forget)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "prod-db.ps1")

if ($Forget) {
  if (Test-Path $ProdDbFile) { Remove-Item $ProdDbFile; Write-Host "Saved login deleted." }
  else { Write-Host "There is no saved login." }
  return
}

$psql = Join-Path (Split-Path $PgDump) "psql.exe"
if (-not (Test-Path $psql)) { throw "psql not found at $psql. See the install line at the top of backup-db.ps1." }
if (-not $Url) { $Url = Read-Host "Connection string (Session pooler, with password)" -AsSecureString }

try {
  $login = Set-PgLogin $Url
  Write-Host "Testing the login..."
  & $psql --no-psqlrc --no-password --quiet --tuples-only --dbname=$login --command="select 1" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Couldn't log in, so nothing was saved." }
} finally {
  Clear-PgLogin
}

New-Item -ItemType Directory -Force (Split-Path $ProdDbFile) | Out-Null
ConvertFrom-SecureString $Url | Set-Content -Encoding ascii $ProdDbFile
Write-Host "Saved, encrypted, in $ProdDbFile"
