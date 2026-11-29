param(
  [string]$OutputDir = "",
  [switch]$IncludeOutbox
)

$ErrorActionPreference = "Stop"

$InstallerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BridgeRoot = Split-Path -Parent $InstallerDir
$EnvFile = Join-Path $BridgeRoot ".env"
$DbFile = Join-Path $BridgeRoot "data\bridge.sqlite"

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Error "Please run export-migration.ps1 as Administrator so the service can be safely stopped."
  exit 1
}

if (-not (Test-Path $EnvFile)) {
  Write-Error "Cannot find .env at $EnvFile"
  exit 1
}

# Prevent two active bridges from running simultaneously
$svc = Get-Service -Name "ManAndMachineADMSBridge" -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") {
  Write-Host "Stopping ManAndMachineADMSBridge on this PC to prevent duplicate active bridges..." -ForegroundColor Yellow
  Stop-Service -Name "ManAndMachineADMSBridge" -Force
  $svc.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(20))
}

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
  $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $OutputDir = Join-Path $BridgeRoot "migration-bundle-$stamp"
}
New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null

# Export safe .env configuration (never echo secrets to console)
Copy-Item -Path $EnvFile -Destination (Join-Path $OutputDir ".env") -Force

$outboxExported = $false
if ($IncludeOutbox -and (Test-Path $DbFile)) {
  # Checkpoint WAL before copying SQLite
  Push-Location $BridgeRoot
  try {
    & node -e "const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync('./data/bridge.sqlite'); db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); db.close();"
  } finally {
    Pop-Location
  }
  Copy-Item -Path $DbFile -Destination (Join-Path $OutputDir "bridge.sqlite") -Force
  $outboxExported = $true
}

$manifest = @{
  exportedAt = (Get-Date).ToString("o")
  sourceHost = $env:COMPUTERNAME
  outboxIncluded = $outboxExported
  note = "Keep this folder secure (contains .env with BRIDGE_SHARED_SECRET). Delete after import."
} | ConvertTo-Json -Depth 3
Set-Content -Path (Join-Path $OutputDir "migration-manifest.json") -Value $manifest -Encoding UTF8

Write-Host "`nMigration bundle created at: $OutputDir" -ForegroundColor Green
Write-Host "Old bridge service is STOPPED to prevent split-brain processing." -ForegroundColor Yellow
Write-Host "Copy this folder to the new PC and run: .\installer\import-migration.ps1 -BundleDir <path>" -ForegroundColor Cyan
