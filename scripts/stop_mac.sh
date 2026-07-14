#!/usr/bin/env bash
# Avatar — stop script for Mac (Docker)
# Usage: bash scripts/stop_mac.sh

CONT="avatar"

if docker ps -aq -f "name=^${CONT}$" | grep -q .; then
    echo "Stopping container '$CONT'..."
    docker stop "$CONT" >/dev/null
    docker rm   "$CONT" >/dev/null
    echo "Stopped."
else
    echo "No running container named '$CONT'."
fi
