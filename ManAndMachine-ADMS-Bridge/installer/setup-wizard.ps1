$ErrorActionPreference = "Stop"

$InstallerDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BridgeRoot = Split-Path -Parent $InstallerDir
$EnvFile = Join-Path $BridgeRoot ".env"
$EnvExample = Join-Path $BridgeRoot ".env.example"

# 1. Verify Administrator privileges
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Error "Please run Install-ManAndMachineBridge.bat as Administrator."
  exit 1
}

# 2. Check Node.js >= 22.5.0
Write-Host "`n[1/7] Checking Node.js LTS (>= 22.5.0)..." -ForegroundColor Cyan
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeOk = $false
if ($nodeCmd) {
  $verRaw = (& node -v).Trim().TrimStart('v')
  $parts = $verRaw.Split('.')
  $major = [int]$parts[0]
  $minor = [int]$parts[1]
  if ($major -gt 22 -or ($major -eq 22 -and $minor -ge 5)) {
    $nodeOk = $true
    Write-Host "  OK: Node.js v$verRaw found." -ForegroundColor Green
  } else {
    Write-Warning "Found Node.js v$verRaw, but >= 22.5.0 is required for built-in SQLite."
  }
}

if (-not $nodeOk) {
  $winget = Get-Command winget -ErrorAction SilentlyContinue
  if ($winget) {
    $ans = Read-Host "Install Node.js LTS now via winget? (Y/n)"
    if ($ans -eq "" -or $ans -match "^[Yy]") {
      & winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
      $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
    }
  }
  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if (-not $nodeCmd) {
    Write-Error "Node.js >= 22.5.0 is required. Install Node.js LTS from https://nodejs.org/ and re-run this installer."
    exit 1
  }
}

# 3. Install dependencies only if package.json declares dependencies
Write-Host "`n[2/7] Checking project dependencies..." -ForegroundColor Cyan
Push-Location $BridgeRoot
try {
  $pkgJson = Get-Content (Join-Path $BridgeRoot "package.json") -Raw | ConvertFrom-Json
  $hasDeps = ($pkgJson.dependencies -and ($pkgJson.dependencies.PSObject.Properties.Count -gt 0))
  if (-not $hasDeps) {
    Write-Host "  OK: Zero external runtime dependencies required." -ForegroundColor Green
  } else {
    if (Test-Path (Join-Path $BridgeRoot "package-lock.json")) {
      & npm ci --omit=dev 2>$null
      if ($LASTEXITCODE -ne 0) { & npm install --omit=dev }
    } else {
      & npm install --omit=dev
    }
    Write-Host "  OK: Dependencies ready." -ForegroundColor Green
  }
} finally {
  Pop-Location
}

# 4. Configure .env (without hardcoding serials or LAN IPs)
Write-Host "`n[3/7] Configuring environment (.env)..." -ForegroundColor Cyan
$needConfig = -not (Test-Path $EnvFile)
if (-not $needConfig) {
  $reconf = Read-Host "Existing .env found. Reconfigure backend URL / pairing secret? (y/N)"
  if ($reconf -match "^[Yy]") { $needConfig = $true }
}

if ($needConfig) {
  $defaultUrl = "https://man-and-machine.onrender.com"
  $urlInput = Read-Host "Render Backend URL [$defaultUrl]"
  if ([string]::IsNullOrWhiteSpace($urlInput)) { $urlInput = $defaultUrl }

  $secInput = Read-Host "Enter ADMS Shared Secret (matches Render ADMS_SHARED_SECRET)" -AsSecureString
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secInput)
  try {
    $plainSecret = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  } finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }

  if ([string]::IsNullOrWhiteSpace($plainSecret)) {
    Write-Error "BRIDGE_SHARED_SECRET cannot be empty."
    exit 1
  }

  $envContent = @"
BRIDGE_HOST=0.0.0.0
BRIDGE_PORT=8081
RENDER_BACKEND_URL=$($urlInput.Trim().TrimEnd('/'))
BRIDGE_SHARED_SECRET=$($plainSecret.Trim())
ALLOWED_DEVICE_SERIALS=
ALLOWED_DEVICE_IPS=
DEVICE_REGISTRY_POLL_INTERVAL_MS=60000
SQLITE_DB_PATH=./data/bridge.sqlite
CLOUD_REQUEST_TIMEOUT_MS=10000
RETRY_POLL_INTERVAL_MS=5000
RETRY_BASE_DELAY_MS=5000
RETRY_MAX_DELAY_MS=300000
MAX_RETRY_ATTEMPTS=25
BATCH_FLUSH_LIMIT=20
HEALTH_BIND_LOCAL_ONLY=true
LOG_LEVEL=info
LOG_DIR=./logs
"@
  if (Test-Path $EnvFile) {
    try {
      (Get-Item $EnvFile -Force).Attributes = 'Normal'
    } catch {}
    & icacls $EnvFile /grant "Administrators:F" 2>$null | Out-Null
    & icacls $EnvFile /grant "${env:USERDOMAIN}\${env:USERNAME}:F" 2>$null | Out-Null
  }

  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($EnvFile, $envContent, $utf8NoBom)
  Write-Host "  OK: Saved .env configuration." -ForegroundColor Green
}

# 5. Validate settings and test Render pairing (never print secret)
Write-Host "`n[4/7] Validating configuration and testing Render pairing..." -ForegroundColor Cyan
Push-Location $BridgeRoot
try {
  $valScript = @'
const { loadSettings } = require('./src/config/settings');
const { createRenderClient } = require('./src/cloud/renderClient');
(async () => {
  const settings = loadSettings();
  const logger = { info() {}, warn() {}, error() {}, debug() {} };
  const client = createRenderClient(settings, logger);
  const res = await client.fetchAllowedDevices();
  if (!res.ok) {
    console.error('PAIRING_FAILED HTTP=' + res.statusCode + ' ERR=' + (res.error || ''));
    process.exit(2);
  }
  const parsed = JSON.parse(res.body || '{}');
  const count = Array.isArray(parsed.serials) ? parsed.serials.length : 0;
  console.log('PAIRING_OK DEVICES=' + count + ' PORT=' + settings.bridgePort);
})();
'@
  $pairOut = & node -e $valScript
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "Could not pair with Render backend ($pairOut). Check URL/secret or internet connectivity."
  } else {
    Write-Host "  OK: $pairOut" -ForegroundColor Green
  }
} finally {
  Pop-Location
}

# 6. Network diagnostics & Port 8081 check
Write-Host "`n[5/7] Running local network diagnostics..." -ForegroundColor Cyan
$portInUse = Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue
if ($portInUse) {
  Write-Warning "Port 8081 is currently in use (PID: $($portInUse[0].OwningProcess)). If updating an existing bridge, it will be restarted."
} else {
  Write-Host "  OK: Port 8081 is available." -ForegroundColor Green
}

$lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -ne '127.0.0.1' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
  Select-Object -ExpandProperty IPAddress

# 7. Install Windows Service + Firewall + ACLs + Desktop Shortcuts
Write-Host "`n[6/7] Installing Windows Service, hardening ACLs & Firewall..." -ForegroundColor Cyan
$serviceInstalled = $false
try {
  $existingSvc = Get-Service -Name "ManAndMachineADMSBridge" -ErrorAction SilentlyContinue
  if ($existingSvc) {
    Stop-Service -Name "ManAndMachineADMSBridge" -Force -ErrorAction SilentlyContinue
    & (Join-Path $InstallerDir "uninstall-service.ps1") 2>$null
  }
  & (Join-Path $InstallerDir "install-service.ps1")
  $serviceInstalled = $true
} catch {
  Write-Warning "Windows Service installation failed (e.g. offline WinSW download): $($_.Exception.Message)"
  Write-Warning "Applying ACLs and Firewall rules directly; you can start the bridge manually via installer\start-manual.bat."
  & (Join-Path $InstallerDir "protect-files.ps1")
  & (Join-Path $InstallerDir "configure-firewall.ps1")
}

Write-Host "`n[7/7] Creating Desktop shortcuts..." -ForegroundColor Cyan
$desktop = [Environment]::GetFolderPath("Desktop")
$wsh = New-Object -ComObject WScript.Shell

$dashUrl = Join-Path $desktop "Man & Machine Bridge Dashboard.url"
Set-Content -Path $dashUrl -Value "[InternetShortcut]`r`nURL=http://127.0.0.1:8081/dashboard`r`n" -Encoding ASCII

foreach ($item in @(
  @{ Name = "Start ADMS Bridge.lnk"; Target = (Join-Path $InstallerDir "start-service.bat") },
  @{ Name = "Stop ADMS Bridge.lnk"; Target = (Join-Path $InstallerDir "stop-service.bat") },
  @{ Name = "Restart ADMS Bridge.lnk"; Target = (Join-Path $InstallerDir "restart-service.bat") }
)) {
  $sc = $wsh.CreateShortcut((Join-Path $desktop $item.Name))
  $sc.TargetPath = $item.Target
  $sc.WorkingDirectory = $InstallerDir
  $sc.Save()
}

Write-Host "`n============================================================" -ForegroundColor Green
Write-Host "  INSTALLATION COMPLETE" -ForegroundColor Green
Write-Host "============================================================" -ForegroundColor Green
Write-Host "  Local Dashboard : http://127.0.0.1:8081/dashboard" -ForegroundColor Yellow
Write-Host "  Detected LAN IP : $(($lanIps -join ', '))" -ForegroundColor Yellow
Write-Host "  X2008 Config    : Set Cloud Server Address to this PC's LAN IP, Port 8081, HTTPS OFF" -ForegroundColor White
Write-Host "  (No X2008 settings were modified automatically.)" -ForegroundColor DarkGray
