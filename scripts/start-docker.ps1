# Start Docker Desktop cleanly on this machine.
#
# On Windows build 26300, AF_UNIX socket files left by a previous Docker run
# become undeletable and Docker Desktop crashes at start ("remove ...sock: The
# file cannot be accessed by the system"). Renaming the folders that hold them
# works without admin, so this script does that before every start.
#
# Runs at logon (Startup folder shortcut, Docker's own autostart is off) and
# before `npm run db:start`. Safe to run when Docker is already healthy: it
# then does nothing.
#
# Must run in a normal user shell, not the Claude app's sandboxed shell: the
# app sees its own copy of %LOCALAPPDATA%.

param(
  [int]$TimeoutSeconds = 240,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$msg) {
  if (-not $Quiet) { Write-Host "[start-docker] $msg" }
}

function Test-DockerReady {
  try {
    & docker info --format '{{.ServerVersion}}' *> $null
    return ($LASTEXITCODE -eq 0)
  } catch {
    return $false
  }
}

$dockerExe = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
if (-not (Test-Path $dockerExe)) { throw "Docker Desktop not found at $dockerExe" }

if (Test-DockerReady) {
  Write-Step 'Docker is already running.'
  exit 0
}

# Docker is not answering. If its UI process is up, it is either still starting
# or stuck on the socket crash; give a starting one a short grace period.
$procNames = 'Docker Desktop', 'com.docker.backend', 'com.docker.build', 'com.docker.dev-envs'
if (Get-Process -Name $procNames -ErrorAction SilentlyContinue) {
  Write-Step 'Docker is running but not ready; waiting 30s before restarting it.'
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline) {
    if (Test-DockerReady) { Write-Step 'Docker is ready.'; exit 0 }
    Start-Sleep -Seconds 3
  }
  Write-Step 'Stopping Docker Desktop.'
  Get-Process -Name $procNames -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep -Seconds 3
}

# Move the socket folders out of the way. Docker recreates them on start.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$stale = @(
  (Join-Path $env:LOCALAPPDATA 'Docker\run'),
  (Join-Path $env:LOCALAPPDATA 'docker-secrets-engine')
)
foreach ($dir in $stale) {
  if (Test-Path $dir) {
    $newName = (Split-Path $dir -Leaf) + ".stale-$stamp"
    Rename-Item -LiteralPath $dir -NewName $newName
    Write-Step "Renamed $dir -> $newName"
  }
}

# Old renamed folders can usually be deleted once Windows has rebooted.
$parents = @($env:LOCALAPPDATA, (Join-Path $env:LOCALAPPDATA 'Docker'))
foreach ($parent in $parents) {
  Get-ChildItem -LiteralPath $parent -Directory -Filter '*.stale-*' -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -notlike "*.stale-$stamp" } |
    ForEach-Object {
      try {
        Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction Stop
        Write-Step "Deleted old $($_.FullName)"
      } catch {
        # Still locked until the next reboot; try again next time.
      }
    }
}

Write-Step 'Starting Docker Desktop.'
Start-Process -FilePath $dockerExe

$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
while ((Get-Date) -lt $deadline) {
  if (Test-DockerReady) { Write-Step 'Docker is ready.'; exit 0 }
  Start-Sleep -Seconds 3
}
Write-Error "Docker did not become ready within $TimeoutSeconds seconds."
exit 1
