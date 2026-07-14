# Avatar — start script for Windows (Docker)
# Usage: .\scripts\start_pc.ps1
# Stops any existing container, rebuilds, and starts fresh.

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$IMAGE  = "avatar"
$CONT   = "avatar"
$PORT   = 8000
$ENVFILE = "$PSScriptRoot\..\\.env"

# ── Stop & remove existing container ─────────────────────────────────────────
$existing = docker ps -aq -f "name=^${CONT}$" 2>$null
if ($existing) {
    Write-Host "Stopping existing container..."
    docker stop $CONT | Out-Null
    docker rm   $CONT | Out-Null
}

# ── Build ─────────────────────────────────────────────────────────────────────
Write-Host "Building Docker image '$IMAGE'..."
docker build -t $IMAGE "$PSScriptRoot\.."

if ($LASTEXITCODE -ne 0) {
    Write-Error "Build failed."
    exit 1
}

# ── Load .env for runtime ─────────────────────────────────────────────────────
if (-not (Test-Path $ENVFILE)) {
    Write-Error ".env file not found at $ENVFILE"
    exit 1
}

$envArgs = @()
Get-Content $ENVFILE | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#")) {
        $envArgs += "--env"
        $envArgs += $line
    }
}

# Force COOKIE_SECURE=0 for local HTTP
$envArgs += "--env"
$envArgs += "COOKIE_SECURE=0"

# ── Run ───────────────────────────────────────────────────────────────────────
Write-Host "Starting container on http://localhost:$PORT ..."
docker run -d `
    --name $CONT `
    -p "${PORT}:8000" `
    @envArgs `
    $IMAGE

if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to start container."
    exit 1
}

Write-Host ""
Write-Host "Avatar is running:"
Write-Host "  Visitor:  http://localhost:$PORT"
Write-Host "  Admin:    http://localhost:$PORT/admin"
Write-Host "  Health:   http://localhost:$PORT/health"
Write-Host ""
Write-Host "To view logs:  docker logs -f $CONT"
Write-Host "To stop:       .\scripts\stop_pc.ps1"
