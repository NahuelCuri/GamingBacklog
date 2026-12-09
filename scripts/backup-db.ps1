# Full backup of the production Supabase database: schema and data of the
# public, auth and storage schemas. Read-only: it changes nothing in the project.
#
# Uses pg_dump from the conda env "pgtools" (no Docker needed):
#   conda create -n pgtools -c conda-forge --override-channels postgresql=17 -y
# or set $env:PG_DUMP to another pg_dump.exe (version >= the server's).
#
# Asks for the connection string: Supabase dashboard → Connect → "Session pooler"
# (port 5432), with your database password in place of [YOUR-PASSWORD].
#
# Output goes OUTSIDE the repo (it holds personal data and emails):
#   Documents\Backups\backlog\<date-time>\
#     full.dump   everything, restorable with pg_restore
#     schema.sql  public schema: tables, functions, policies (readable)
#     data.sql    rows of public + auth + storage as COPY blocks (readable)
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1

$ErrorActionPreference = "Stop"

$pgDump = if ($env:PG_DUMP) { $env:PG_DUMP } else { Join-Path $env:USERPROFILE "miniconda3\envs\pgtools\Library\bin\pg_dump.exe" }
if (-not (Test-Path $pgDump)) { throw "pg_dump not found at $pgDump. See the install line at the top of this script." }

$secure = Read-Host "Connection string (Session pooler, with password)" -AsSecureString
$url = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
if ($url -notmatch '^postgres(ql)?://') { throw "That doesn't look like a postgresql:// connection string." }
if ($url -match '\[YOUR-PASSWORD\]') { throw "Replace [YOUR-PASSWORD] with the database password." }

$out = Join-Path ([Environment]::GetFolderPath("MyDocuments")) ("Backups\backlog\" + (Get-Date -Format "yyyy-MM-dd_HHmm"))
New-Item -ItemType Directory -Force $out | Out-Null
$env:PGCONNECT_TIMEOUT = "20"

function Invoke-Dump([string]$label, [string[]]$dumpArgs) {
  Write-Host "Dumping $label..."
  & $pgDump --dbname=$url @dumpArgs
  if ($LASTEXITCODE -ne 0) { throw "$label dump failed (exit $LASTEXITCODE)" }
}

try {
  Invoke-Dump "everything (full.dump)" @("-Fc", "-n", "public", "-n", "auth", "-n", "storage", "-f", (Join-Path $out "full.dump"))
  Invoke-Dump "schema (schema.sql)"    @("--schema-only", "-n", "public", "-f", (Join-Path $out "schema.sql"))
  Invoke-Dump "data (data.sql)"        @("--data-only", "-n", "public", "-n", "auth", "-n", "storage", "-f", (Join-Path $out "data.sql"))
} finally {
  $url = $null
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
