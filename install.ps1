# RentaSweep by RENTAGONE installer for Windows
#
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
# or:
#   irm https://YOUR-DOMAIN/install.ps1 | iex
#
# Downloads the compiled RentaSweep binary from RENTAGONE/rentasweep-releases,
# installs it under LOCALAPPDATA, and registers the commands rentasweep and rsw.

$ErrorActionPreference = "Stop"

$Base = if ($env:RENTASWEEP_BASE) { $env:RENTASWEEP_BASE } else { "https://github.com/RENTAGONE/rentasweep-releases/releases/latest/download" }
$BinDir = Join-Path $env:LOCALAPPDATA "RentaSweep"
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$Asset = "rentasweep-windows-x64.exe"
$Target = Join-Path $BinDir "rentasweep.exe"

Write-Host "RentaSweep by RENTAGONE"
Write-Host "Downloading $Base/$Asset"
Invoke-WebRequest -Uri "$Base/$Asset" -OutFile $Target -UseBasicParsing

$Shortcut = Join-Path $BinDir "rsw.exe"
Copy-Item $Target $Shortcut -Force

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", $UserPath + ";" + $BinDir, "User")
  Write-Host "Added $BinDir to your user PATH."
}

Write-Host ""
Write-Host "Installed to $BinDir"
Write-Host "Open a new terminal, then run: rentasweep --doctor"
Write-Host "Short command: rsw --version"
