# RentaScout by RENTAGONE v7.1 installer for Windows
#
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
# or:
#   irm https://YOUR-DOMAIN/install.ps1 | iex
#
# Downloads the compiled Nuitka binary, installs it under LOCALAPPDATA, and
# registers the global commands rentagone and rg. Python is not required.

$ErrorActionPreference = "Stop"

$Base = if ($env:RENTASCOUT_BASE) { $env:RENTASCOUT_BASE } else { "https://github.com/RENTAGONE/rentascout-releases/releases/latest/download" }
$BinDir = Join-Path $env:LOCALAPPDATA "RentaScout"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$Asset = "rentascout-windows-x64.exe"
$Target = Join-Path $BinDir "rentagone.exe"

Write-Host "RentaScout by RENTAGONE v7.1"
Write-Host "Downloading $Base/$Asset"
Invoke-WebRequest -Uri "$Base/$Asset" -OutFile $Target -UseBasicParsing

$Shortcut = Join-Path $BinDir "rg.exe"
Copy-Item $Target $Shortcut -Force

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", $UserPath + ";" + $BinDir, "User")
  Write-Host "Added $BinDir to your user PATH."
}

Write-Host ""
Write-Host "Installed to $BinDir"
Write-Host "Open a new terminal, then run: rentagone --doctor"
Write-Host "Short command: rg --version"
