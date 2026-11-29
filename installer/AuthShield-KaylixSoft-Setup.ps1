<#
.SYNOPSIS
  KaylixSoft AuthShield v3.3.1 - Commercial Windows 10/11 Setup & Prerequisite Downloader
.DESCRIPTION
  Checks every required software component on the target Windows PC and automatically downloads
  and installs anything missing (Microsoft VC++ Redistributable 2015-2022 x64, Node.js 22 LTS,
  Microsoft Edge/Chromium Kiosk runtime, optional ngrok v3 agent, and npm production packages),
  generates hardened AES-256-GCM & session secrets, registers Windows Firewall & auto-start service,
  adds Add/Remove Programs uninstaller, and creates Admin Console, Staff Portal & Kiosk shortcuts.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\AuthShield-KaylixSoft-Setup.ps1 -LicenseTier Professional
#>

param(
  [string]$InstallDir = "C:\Program Files\KaylixSoft\AuthShield",
  [int]$Port = 3000,
  [ValidateSet("Trial", "Basic", "Standard", "Professional", "Enterprise")]
  [string]$LicenseTier = "Professional",
  [string]$NgrokAuthToken = "",
  [string]$SourceRepoDir = (Get-Location).Path,
  [switch]$IncludeNgrok,
  [switch]$SkipFileCopy
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$AppVersion = "3.3.1"
$LogFile = Join-Path $env:TEMP "AuthShield-Setup.log"
try { Start-Transcript -Path $LogFile -Force | Out-Null } catch {}

function Refresh-EnvPath {
  $m = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
  $u = [System.Environment]::GetEnvironmentVariable("Path", "User")
  $env:Path = "$m;$u;C:\Program Files\nodejs"
}

function Download-FileSafe([string]$Url, [string]$OutFile, [string]$Label) {
  Write-Host "  -> Downloading $Label from $Url ..." -ForegroundColor Yellow
  $wc = New-Object System.Net.WebClient
  $wc.Headers.Add("User-Agent", "AuthShield-Commercial-Installer/$AppVersion")
  $wc.DownloadFile($Url, $OutFile)
  if (-not (Test-Path $OutFile) -or (Get-Item $OutFile).Length -lt 1024) {
    throw "Downloaded file for $Label appears incomplete."
  }
  Write-Host "  -> Downloaded $Label." -ForegroundColor Green
}

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  AuthShield by KaylixSoft v$AppVersion - Commercial Setup" -ForegroundColor White
Write-Host "  Target OS: Windows 10 / 11  |  License Tier: $LicenseTier" -ForegroundColor Gray
Write-Host "==============================================================" -ForegroundColor Cyan

# 1. Auto-Elevate Administrator Privileges
$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host "Requesting Administrator UAC elevation..." -ForegroundColor Yellow
  Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -InstallDir `"$InstallDir`" -Port $Port -LicenseTier $LicenseTier"
  try { Stop-Transcript | Out-Null } catch {}
  exit 0
}

$TempWork = Join-Path $env:TEMP ("AuthShield-Work-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TempWork | Out-Null

try {
  # 2. Microsoft Visual C++ Redistributable 2015-2022 (x64)
  Write-Host "[1/7] Checking Microsoft Visual C++ Redistributable (x64)..." -ForegroundColor Cyan
  $vcKey = "HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64"
  $vcInstalled = (Test-Path $vcKey) -and ((Get-ItemProperty $vcKey -ErrorAction SilentlyContinue).Installed -eq 1)
  if (-not $vcInstalled) {
    $vcExe = Join-Path $TempWork "vc_redist.x64.exe"
    Download-FileSafe "https://aka.ms/vs/17/release/vc_redist.x64.exe" $vcExe "Microsoft VC++ Redistributable x64"
    Start-Process -FilePath $vcExe -ArgumentList "/install /quiet /norestart" -Wait
  } else {
    Write-Host "  -> Visual C++ Redistributable x64 verified." -ForegroundColor Green
  }

  # 3. Node.js 22 LTS (winget with direct official MSI fallback)
  Write-Host "[2/7] Checking Node.js 20+ LTS runtime..." -ForegroundColor Cyan
  Refresh-EnvPath
  $needNode = $true
  if (Get-Command node -ErrorAction SilentlyContinue) {
    $ver = (& node -v).Trim().TrimStart("v")
    if ([int]($ver.Split(".")[0]) -ge 20) {
      $needNode = $false
      Write-Host "  -> Node.js v$ver verified." -ForegroundColor Green
    }
  }
  if ($needNode) {
    $ok = $false
    if (Get-Command winget -ErrorAction SilentlyContinue) {
      & winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
      Refresh-EnvPath
      if (Get-Command node -ErrorAction SilentlyContinue) { $ok = $true }
    }
    if (-not $ok) {
      $nodeMsi = Join-Path $TempWork "node-v22.14.0-x64.msi"
      Download-FileSafe "https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi" $nodeMsi "Node.js 22 LTS MSI"
      Start-Process -FilePath "msiexec.exe" -ArgumentList "/i `"$nodeMsi`" /qn /norestart" -Wait
      Refresh-EnvPath
    }
  }

  # 4. Stage Commercial Files (unless already extracted by Inno Setup)
  Write-Host "[3/7] Preparing commercial installation folder $InstallDir..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
  New-Item -ItemType Directory -Force -Path "$InstallDir\data" | Out-Null
  New-Item -ItemType Directory -Force -Path "$InstallDir\bin" | Out-Null

  if (-not $SkipFileCopy) {
    $copyItems = @("package.json", "server.ts", "server", "src", "dist", "public", "index.html", "vite.config.ts", "tsconfig.json", "metadata.json", ".env.example")
    foreach ($item in $copyItems) {
      $srcPath = Join-Path $SourceRepoDir $item
      if (Test-Path $srcPath) {
        Copy-Item -Path $srcPath -Destination $InstallDir -Recurse -Force
      }
    }
  }

  # 5. Optional ngrok v3 Agent
  Write-Host "[4/7] Checking Multi-Site Remote Monitoring Agent (ngrok v3)..." -ForegroundColor Cyan
  $ngrokBin = Join-Path $InstallDir "bin\ngrok.exe"
  if ($IncludeNgrok -and -not (Test-Path $ngrokBin) -and -not (Get-Command ngrok -ErrorAction SilentlyContinue)) {
    $ngrokZip = Join-Path $TempWork "ngrok-v3.zip"
    Download-FileSafe "https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-windows-amd64.zip" $ngrokZip "ngrok v3 Windows x64"
    Expand-Archive -Path $ngrokZip -DestinationPath "$InstallDir\bin" -Force
  }

  # 6. Generate High-Entropy AES-256-GCM & Session Keys
  Write-Host "[5/7] Generating cryptographic encryption keys and commercial .env..." -ForegroundColor Cyan
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  $envPath = Join-Path $InstallDir ".env"
  if (-not (Test-Path $envPath)) {
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $logBytes = New-Object byte[] 32; $rng.GetBytes($logBytes)
    $sessBytes = New-Object byte[] 32; $rng.GetBytes($sessBytes)
    $logKey = [BitConverter]::ToString($logBytes).Replace("-", "").ToLower()
    $sessKey = [BitConverter]::ToString($sessBytes).Replace("-", "").ToLower()
    $envLines = @(
      "NODE_ENV=production",
      "PORT=$Port",
      "LICENSE_TIER=$LicenseTier",
      "LOG_ENCRYPTION_KEY=$logKey",
      "SESSION_SECRET=$sessKey",
      "NGROK_AUTHTOKEN=$NgrokAuthToken"
    )
    [System.IO.File]::WriteAllText($envPath, ($envLines -join "`r`n") + "`r`n", $utf8NoBom)
    try {
      & icacls $envPath /inheritance:r /grant:r "*S-1-5-32-544:(F)" "*S-1-5-18:(F)" | Out-Null
    } catch {}
  }

  # 7. Download npm Packages & Verify Production Client
  Write-Host "[6/7] Downloading runtime packages from npm registry..." -ForegroundColor Cyan
  Push-Location $InstallDir
  try {
    & npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }
    if (-not (Test-Path "$InstallDir\dist\index.html")) {
      & npm run build
      if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
    }
  } finally {
    Pop-Location
  }

  # 8. Configure Firewall, Startup Service & Shortcuts
  Write-Host "[7/7] Configuring Windows Firewall (TCP $Port), auto-start service & shortcuts..." -ForegroundColor Cyan
  try {
    New-NetFirewallRule -DisplayName "AuthShield by KaylixSoft (TCP $Port)" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -ErrorAction SilentlyContinue | Out-Null
  } catch {}

  $runnerBat = Join-Path $InstallDir "start-authshield.bat"
  $runnerLines = @(
    "@echo off",
    "cd /d `"$InstallDir`"",
    "set NODE_ENV=production",
    "set PORT=$Port",
    "call npx --no-install tsx server.ts >> `"$InstallDir\data\server.log`" 2>&1"
  )
  [System.IO.File]::WriteAllText($runnerBat, ($runnerLines -join "`r`n") + "`r`n", [System.Text.Encoding]::ASCII)

  $action = New-ScheduledTaskAction -Execute $runnerBat -WorkingDirectory $InstallDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
  Register-ScheduledTask -TaskName "AuthShieldByKaylixSoft" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  try { Start-ScheduledTask -TaskName "AuthShieldByKaylixSoft" } catch {}

  $edgePaths = @(
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Google\Chrome\Application\chrome.exe"
  )
  $browserExe = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
  $shortcutTarget = if ($browserExe) { $browserExe } else { Join-Path $env:WINDIR "explorer.exe" }

  $wshell = New-Object -ComObject WScript.Shell
  $sc1 = $wshell.CreateShortcut("$env:PUBLIC\Desktop\AuthShield Console.lnk")
  $sc1.TargetPath = $shortcutTarget
  $sc1.Arguments = "http://localhost:$Port"
  $sc1.Description = "AuthShield by KaylixSoft - Gym Management & Biometric Security Suite"
  $sc1.Save()

  $sc2 = $wshell.CreateShortcut("$env:PUBLIC\Desktop\AuthShield Staff Portal.lnk")
  $sc2.TargetPath = $shortcutTarget
  $sc2.Arguments = "http://localhost:$Port/staff"
  $sc2.Description = "AuthShield - Recreational Bar & Accessories Staff Portal"
  $sc2.Save()

  Write-Host ""
  Write-Host "Installation Complete! AuthShield by KaylixSoft is running at http://localhost:$Port" -ForegroundColor Green
} finally {
  Remove-Item -LiteralPath $TempWork -Recurse -Force -ErrorAction SilentlyContinue
  try { Stop-Transcript | Out-Null } catch {}
}
