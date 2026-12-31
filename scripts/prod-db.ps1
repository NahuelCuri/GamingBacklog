# Shared by save-db-login.ps1 and backup-db.ps1 (dot-sourced, not run directly).
#
# The saved login is the production connection string, encrypted by Windows (DPAPI):
# only this Windows account on this PC can decrypt it. It lives outside the repo.
# Nothing here prints the connection string or the password.

$ProdDbFile = Join-Path $env:USERPROFILE ".backlog\prod-db-url.dpapi"

$PgDump = if ($env:PG_DUMP) { $env:PG_DUMP } else { Join-Path $env:USERPROFILE "miniconda3\envs\pgtools\Library\bin\pg_dump.exe" }

# Puts the password in PGPASSWORD (this process only) and returns the connection
# string without it, so the password never shows in the process list or in errors.
function Set-PgLogin([securestring]$secure) {
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }

  if ($url -notmatch '^postgres(ql)?://') { throw "That doesn't look like a postgresql:// connection string." }
  if ($url -match '\[YOUR-PASSWORD\]') { throw "Replace [YOUR-PASSWORD] with the database password." }
  if ($url -notmatch '^(postgres(?:ql)?://[^:/@]+):(.+)@([^@]+)$') { throw "The connection string has no password in it." }

  $env:PGPASSWORD = [Uri]::UnescapeDataString($Matches[2])
  $env:PGCONNECT_TIMEOUT = "20"
  return "$($Matches[1])@$($Matches[3])"
}

function Clear-PgLogin { if (Test-Path Env:PGPASSWORD) { Remove-Item Env:PGPASSWORD } }
