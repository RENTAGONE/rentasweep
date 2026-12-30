# RentaSweep by RENTAGONE installer for Windows
#
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
# or:
#   irm https://YOUR-DOMAIN/install.ps1 | iex
#
# Downloads the source bundle from RENTAGONE/rentasweep-releases, installs it
# into an isolated virtual environment under LOCALAPPDATA, and registers the
# commands rentasweep and rentagone for the current user. Python 3.9 or newer
# is required. No administrator rights are needed.

$ErrorActionPreference = "Stop"

$Version = if ($env:RENTASWEEP_VERSION) { $env:RENTASWEEP_VERSION } else { "1.0.0" }
$Base = if ($env:RENTASWEEP_BASE) { $env:RENTASWEEP_BASE } else { "https://github.com/RENTAGONE/rentasweep/archive/refs/heads/main.tar.gz" }
$AppDir = if ($env:RENTASWEEP_HOME) { $env:RENTASWEEP_HOME } else { Join-Path $env:LOCALAPPDATA "RentaSweep" }
$Venv = Join-Path $AppDir "venv"
$SrcDir = Join-Path $AppDir "src"
$BinDir = $AppDir
$Asset = "rentasweep-client.tar.gz"

function Find-Python {
  foreach ($name in @("py", "python", "python3")) {
    $cmd = Get-Command $name -ErrorAction SilentlyContinue
    if ($cmd) {
      try {
        $ok = & $cmd.Source -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 9) else 1)" 2>$null
        if ($LASTEXITCODE -eq 0) { return $cmd.Source }
      } catch { }
    }
  }
  return $null
}

Write-Host "RentaSweep v$Version"
$Python = Find-Python
if (-not $Python) {
  Write-Host "Python 3.9 or newer is required. Install it from https://www.python.org/downloads/ and rerun this installer." -ForegroundColor Red
  exit 1
}

New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
New-Item -ItemType Directory -Force -Path $SrcDir | Out-Null

$Archive = Join-Path $AppDir $Asset
$Unpack = Join-Path $AppDir "unpack"
Write-Host "Downloading $Base"
Invoke-WebRequest -Uri "$Base" -OutFile $Archive -UseBasicParsing

$Tar = Get-Command tar -ErrorAction SilentlyContinue
if (-not $Tar) {
  Write-Host "tar is required to unpack the download. Windows 10 and newer include it." -ForegroundColor Red
  exit 1
}
Remove-Item -Recurse -Force $SrcDir, $Unpack -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $SrcDir, $Unpack | Out-Null
& $Tar.Source -xzf $Archive -C $Unpack
if ($LASTEXITCODE -ne 0) {
  Write-Host "Could not unpack the download." -ForegroundColor Red
  exit 1
}
Remove-Item -Force $Archive -ErrorAction SilentlyContinue
$Found = Get-ChildItem -Path $Unpack -Recurse -Filter "rentasweep_cli.py" -File | Where-Object { $_.Directory.Name -eq "client_v7_1" } | Select-Object -First 1
if (-not $Found) {
  Write-Host "The download does not contain client_v7_1/rentasweep_cli.py." -ForegroundColor Red
  exit 1
}
Move-Item -Path $Found.Directory.FullName -Destination (Join-Path $SrcDir "client_v7_1")
Remove-Item -Recurse -Force $Unpack -ErrorAction SilentlyContinue
Remove-Item -Force $Archive -ErrorAction SilentlyContinue

$Cli = Join-Path $SrcDir "client_v7_1\rentasweep_cli.py"
if (-not (Test-Path $Cli)) {
  Write-Host "The source bundle does not contain client_v7_1\rentasweep_cli.py." -ForegroundColor Red
  exit 1
}

$VenvPython = Join-Path $Venv "Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
  Write-Host "Creating isolated virtual environment at $Venv"
  & $Python -m venv $Venv
}
& $VenvPython -m pip install --quiet --upgrade pip
$Req = Join-Path $SrcDir "client_v7_1\requirements.txt"
if (Test-Path $Req) {
  & $VenvPython -m pip install --quiet -r $Req
}
# Always install the packages the CLI imports. Older release bundles listed
# requests and openpyxl as optional comments only.
& $VenvPython -m pip install --quiet "rich>=13.4,<15" "requests>=2.28" "openpyxl>=3.1"

$Launcher = Join-Path $BinDir "rentasweep.cmd"
$Alias = Join-Path $BinDir "rentagone.cmd"
$Body = "@echo off`r`n`"$VenvPython`" `"$Cli`" %*`r`n"
Set-Content -Path $Launcher -Value $Body -Encoding ASCII
Set-Content -Path $Alias -Value $Body -Encoding ASCII

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", ($UserPath.TrimEnd(";") + ";" + $BinDir), "User")
  Write-Host "Added $BinDir to your user PATH."
}

Write-Host ""
Write-Host "Installed to $Launcher"
Write-Host "Commands: rentasweep (alias: rentagone)"
Write-Host "Open a new terminal, then run: rentasweep login"
Write-Host "Then check the setup: rentasweep --doctor"
