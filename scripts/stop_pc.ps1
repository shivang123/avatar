# Avatar — stop script for Windows (Docker)
# Usage: .\scripts\stop_pc.ps1

$CONT = "avatar"

$existing = docker ps -aq -f "name=^${CONT}$" 2>$null
if ($existing) {
    Write-Host "Stopping container '$CONT'..."
    docker stop $CONT | Out-Null
    docker rm   $CONT | Out-Null
    Write-Host "Stopped."
} else {
    Write-Host "No running container named '$CONT'."
}
