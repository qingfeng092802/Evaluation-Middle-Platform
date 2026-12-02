#requires -Version 5.1
<#
.SYNOPSIS
  Evaluation Middle Platform Quickstart (Windows PowerShell)
.DESCRIPTION
  Checks Docker -> Starts PostgreSQL -> Ensures .env -> Installs deps (if needed)
  -> Runs DB migrations -> Runs idempotent seed -> Launches full stack (dev:all).
#>

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

function Step([string]$Index, [string]$Message) {
  Write-Host "[quickstart] [$Index/6] $Message" -ForegroundColor Cyan
}

function Fail([string]$Message) {
  Write-Host "[quickstart] [ERR] $Message" -ForegroundColor Red
  exit 1
}

function Ensure-Cmd([string]$Name, [string]$Hint) {
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    Fail "Command '$Name' not found. $Hint"
  }
}

Step "1" "Checking Docker & Node.js toolchain..."
Ensure-Cmd "docker" "Install Docker Desktop and start it first."
Ensure-Cmd "node" "Install Node.js >= 20."
Ensure-Cmd "npm" "Install npm (bundled with Node.js)."

$null = docker info 2>$null
if ($LASTEXITCODE -ne 0) {
  Fail "Docker daemon is not running. Start Docker Desktop and re-run ./quickstart.ps1."
}
Write-Host "[quickstart] [OK] Docker daemon ready"

Step "2" "Preparing environment configuration (.env)..."
if (-not (Test-Path (Join-Path $RootDir ".env"))) {
  if (-not (Test-Path (Join-Path $RootDir ".env.example"))) {
    Fail ".env.example not found in $RootDir"
  }
  Copy-Item (Join-Path $RootDir ".env.example") (Join-Path $RootDir ".env")
  Write-Host "[quickstart] [OK] Created .env from .env.example (default dev credentials applied)"
} else {
  Write-Host "[quickstart] [OK] Existing .env preserved"
}

if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
  Write-Host "[quickstart] [INFO] Installing npm dependencies..."
  npm install
  if ($LASTEXITCODE -ne 0) { Fail "npm install failed." }
}

Step "3" "Starting PostgreSQL 16 container (db)..."
docker compose up -d db
if ($LASTEXITCODE -ne 0) { Fail "docker compose up -d db failed." }

Write-Host "[quickstart] [INFO] Waiting for PostgreSQL pg_isready..."
$deadline = (Get-Date).AddSeconds(60)
$dbReady = $false
while ((Get-Date) -lt $deadline) {
  $null = docker compose exec -T db pg_isready -U eval -d eval_platform 2>$null
  if ($LASTEXITCODE -eq 0) {
    $dbReady = $true
    break
  }
  Start-Sleep -Milliseconds 500
}
if (-not $dbReady) {
  Fail "PostgreSQL did not become ready within 60s."
}
Write-Host "[quickstart] [OK] PostgreSQL is ready on 127.0.0.1:5433/eval_platform"

Step "4" "Applying database migrations (npm run db:migrate)..."
npm run db:migrate
if ($LASTEXITCODE -ne 0) { Fail "Database migration failed." }

Step "5" "Seeding demo providers, prices & benchmark dataset (npm run db:seed)..."
npm run db:seed
if ($LASTEXITCODE -ne 0) { Fail "Database seed failed." }

Step "6" "Launching full stack (fixture:18787 + worker + next:3000)..."
$buildIdPath = Join-Path $RootDir ".next\BUILD_ID"
$devStaticPath = Join-Path $RootDir ".next\static\development"
if ((Test-Path $buildIdPath) -and (-not (Test-Path $devStaticPath))) {
  Write-Host "[quickstart] [INFO] Cleaning previous production .next artifacts before starting dev server..."
  npm run clean:next
  if ($LASTEXITCODE -ne 0) { Fail "Failed to clean .next production artifacts." }
}

Write-Host "[quickstart] [OK] Console: http://127.0.0.1:3000 | API Docs: http://127.0.0.1:3000/api-docs" -ForegroundColor Green
npm run dev:all
exit $LASTEXITCODE
