param(
  [Parameter(Mandatory = $true)]
  [string]$BundleDir
)

$ErrorActionPreference = "Stop"

$InstallerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BridgeRoot = Split-Path -Parent $InstallerDir

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Error "Please run import-migration.ps1 as Administrator."
  exit 1
}

if (-not (Test-Path $BundleDir)) {
  Write-Error "Migration bundle not found: $BundleDir"
  exit 1
}

$bundleEnv = Join-Path $BundleDir ".env"
if (-not (Test-Path $bundleEnv)) {
  Write-Error "Invalid migration bundle: missing .env"
  exit 1
}

$ans = Read-Host "Confirm the OLD computer's ADMS Bridge service is STOPPED/uninstalled (y/N)"
if ($ans -notmatch "^[Yy]") {
  Write-Error "Aborted. Stop the old bridge first so two bridges never process the same X2008."
  exit 1
}

$localSvc = Get-Service -Name "ManAndMachineADMSBridge" -ErrorAction SilentlyContinue
if ($localSvc -and $localSvc.Status -eq "Running") {
  Write-Host "Stopping existing local ManAndMachineADMSBridge service before importing..." -ForegroundColor Yellow
  Stop-Service -Name "ManAndMachineADMSBridge" -Force
  $localSvc.WaitForStatus("Stopped", [TimeSpan]::FromSeconds(20))
}

$destEnv = Join-Path $BridgeRoot ".env"
if (Test-Path $destEnv) {
  try { (Get-Item $destEnv -Force).Attributes = 'Normal' } catch {}
  & icacls $destEnv /grant "Administrators:F" 2>$null | Out-Null
}
Copy-Item -Path $bundleEnv -Destination $destEnv -Force

$bundleDb = Join-Path $BundleDir "bridge.sqlite"
if (Test-Path $bundleDb) {
  $dataDir = Join-Path $BridgeRoot "data"
  New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
  Copy-Item -Path $bundleDb -Destination (Join-Path $dataDir "bridge.sqlite") -Force
}

Write-Host "Configuration imported. Running setup wizard..." -ForegroundColor Cyan
& (Join-Path $InstallerDir "setup-wizard.ps1")
