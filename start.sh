#!/bin/bash
# Starts Ollama (if not already running) and the Repo Chat web server.
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

export OLLAMA_MODELS="$DIR/ollama-models"
export OLLAMA_HOST="127.0.0.1:11434"

if ! curl -s http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "Starting Ollama..."
  "$DIR/bin/ollama" serve > "$DIR/ollama-server.log" 2>&1 &
  for i in $(seq 1 30); do
    curl -s http://127.0.0.1:11434/api/tags >/dev/null 2>&1 && break
    sleep 1
  done
fi

PYTHON_BIN="${PYTHON_BIN:-python3}"
echo "Starting Repo Chat server on http://127.0.0.1:${PORT:-8000}"
exec "$PYTHON_BIN" "$DIR/server.py"
