# One-time setup: start Docker through start-docker.ps1 at logon instead of
# Docker Desktop's own autostart, so stale sockets are cleared first.
# Run in a normal user shell (not the Claude app's shell). No admin needed.

$ErrorActionPreference = 'Stop'

$script = Join-Path $PSScriptRoot 'start-docker.ps1'

# 1. Turn off Docker Desktop's own "Start when you sign in".
$settings = Join-Path $env:APPDATA 'Docker\settings-store.json'
if (Test-Path $settings) {
  $json = Get-Content -Raw -LiteralPath $settings | ConvertFrom-Json
  if ($json.PSObject.Properties.Name -contains 'AutoStart') {
    $json.AutoStart = $false
  } else {
    $json | Add-Member -NotePropertyName AutoStart -NotePropertyValue $false
  }
  $text = $json | ConvertTo-Json -Depth 20
  [IO.File]::WriteAllText($settings, $text, (New-Object Text.UTF8Encoding $false))
  Write-Host "Docker autostart off in $settings"
} else {
  Write-Host "No $settings; turn off Settings > General > Start Docker Desktop when you sign in."
}
# Older Docker versions also register a Run key.
Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Docker Desktop' -ErrorAction SilentlyContinue

# 2. Startup-folder shortcut that runs start-docker.ps1 hidden.
$startup = [Environment]::GetFolderPath('Startup')
$lnkPath = Join-Path $startup 'Start Docker (clean).lnk'
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($lnkPath)
$lnk.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`" -Quiet"
$lnk.WorkingDirectory = $PSScriptRoot
$lnk.WindowStyle = 7
$lnk.Save()
Write-Host "Created $lnkPath"
