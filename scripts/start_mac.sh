#!/usr/bin/env bash
# Avatar — start script for Mac (Docker)
# Usage: bash scripts/start_mac.sh

set -euo pipefail

IMAGE="avatar"
CONT="avatar"
PORT=8000
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
ENVFILE="$REPO_ROOT/.env"

# Stop & remove existing container
if docker ps -aq -f "name=^${CONT}$" | grep -q .; then
    echo "Stopping existing container..."
    docker stop "$CONT" >/dev/null
    docker rm   "$CONT" >/dev/null
fi

# Build
echo "Building Docker image '$IMAGE'..."
docker build -t "$IMAGE" "$REPO_ROOT"

# Run with .env vars
if [[ ! -f "$ENVFILE" ]]; then
    echo "Error: .env not found at $ENVFILE" >&2
    exit 1
fi

echo "Starting container on http://localhost:$PORT ..."
docker run -d \
    --name "$CONT" \
    -p "${PORT}:8000" \
    --env-file "$ENVFILE" \
    -e COOKIE_SECURE=0 \
    "$IMAGE"

echo ""
echo "Avatar is running:"
echo "  Visitor:  http://localhost:$PORT"
echo "  Admin:    http://localhost:$PORT/admin"
echo "  Health:   http://localhost:$PORT/health"
echo ""
echo "To view logs:  docker logs -f $CONT"
echo "To stop:       bash scripts/stop_mac.sh"
