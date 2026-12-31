# Full backup of the production Supabase database: schema and data of the
# public, auth and storage schemas. Read-only: it changes nothing in the project.
#
# Uses pg_dump from the conda env "pgtools" (no Docker needed):
#   conda create -n pgtools -c conda-forge --override-channels postgresql=17 -y
# or set $env:PG_DUMP to another pg_dump.exe (version >= the server's).
#
# Uses the login saved by save-db-login.ps1. Without one it asks for the connection
# string: Supabase dashboard, Connect, "Session pooler" (port 5432), with your
# database password in place of [YOUR-PASSWORD].
#
# Output goes OUTSIDE the repo (it holds personal data and emails):
#   Documents\Backups\backlog\<date-time>\
#     full.dump   everything, restorable with pg_restore
#     schema.sql  public schema: tables, functions, policies (readable)
#     data.sql    rows of public + auth + storage as COPY blocks (readable)
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1

param([string]$OutRoot = (Join-Path ([Environment]::GetFolderPath("MyDocuments")) "Backups\backlog"))

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "prod-db.ps1")

if (-not (Test-Path $PgDump)) { throw "pg_dump not found at $PgDump. See the install line at the top of this script." }

if (Test-Path $ProdDbFile) {
  Write-Host "Using the saved login."
  try { $secure = Get-Content $ProdDbFile | ConvertTo-SecureString }
  catch { throw "Couldn't decrypt the saved login. Save it again with scripts\save-db-login.ps1." }
} else {
  $secure = Read-Host "Connection string (Session pooler, with password)" -AsSecureString
}
$login = Set-PgLogin $secure

$out = Join-Path $OutRoot (Get-Date -Format "yyyy-MM-dd_HHmm")
$isNew = -not (Test-Path $out)
New-Item -ItemType Directory -Force $out | Out-Null
$done = $false

function Invoke-Dump([string]$label, [string[]]$dumpArgs) {
  Write-Host "Dumping $label..."
  & $PgDump --no-password --dbname=$login @dumpArgs
  if ($LASTEXITCODE -ne 0) { throw "$label dump failed (exit $LASTEXITCODE)" }
}

try {
  Invoke-Dump "everything (full.dump)" @("-Fc", "-n", "public", "-n", "auth", "-n", "storage", "-f", (Join-Path $out "full.dump"))
  Invoke-Dump "schema (schema.sql)"    @("--schema-only", "-n", "public", "-f", (Join-Path $out "schema.sql"))
  Invoke-Dump "data (data.sql)"        @("--data-only", "-n", "public", "-n", "auth", "-n", "storage", "-f", (Join-Path $out "data.sql"))
  $done = $true
} finally {
  Clear-PgLogin
  # A failed run must not leave a folder that looks like the newest backup.
  if (-not $done -and $isNew) { Remove-Item -Recurse -Force $out }
}

Write-Host ""
Write-Host "Backup in $out"
Get-ChildItem $out | ForEach-Object { "  {0,-12} {1,10:N0} KB" -f $_.Name, ($_.Length / 1KB) }

# Rows per table: count the lines between each "COPY ... FROM stdin;" and its "\.".
Write-Host ""
Write-Host "Rows per table:"
$table = $null; $n = 0
foreach ($line in Get-Content (Join-Path $out "data.sql")) {
  if ($line -match '^COPY "?(\w+)"?\."?(\w+)"?') { $table = "$($Matches[1]).$($Matches[2])"; $n = 0; continue }
  if ($table) {
    if ($line -eq '\.') { if ($n -gt 0) { "  {0,-35} {1,6}" -f $table, $n }; $table = $null } else { $n++ }
  }
}
