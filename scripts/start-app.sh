#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FRONTEND_DIST="artifacts/before-we-say-i-do/dist/public/index.html"
HOST="${HOST:-0.0.0.0}"
START_MODE="${START_MODE:-split}"
API_PORT="${API_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-5000}"
WEB_CONCURRENCY="${WEB_CONCURRENCY:-2}"

ensure_frontend_build() {
  if [ -f "$FRONTEND_DIST" ]; then
    return
  fi

  if [ "${SKIP_FRONTEND_BUILD:-}" = "1" ]; then
    echo "Frontend build not found at $FRONTEND_DIST and SKIP_FRONTEND_BUILD=1 is set." >&2
    exit 1
  fi

  if ! command -v pnpm >/dev/null 2>&1; then
    echo "Frontend build not found at $FRONTEND_DIST and pnpm is not installed." >&2
    echo "Run 'pnpm run build:frontend' during your cloud build step, or install pnpm at runtime." >&2
    exit 1
  fi

  echo "Frontend build not found; building React app..."
  pnpm --filter @workspace/before-we-say-i-do run build
}

start_api() {
  PORT="$API_PORT" exec python -m gunicorn \
    --bind "${HOST}:${API_PORT}" \
    --workers "$WEB_CONCURRENCY" \
    main:app
}

start_split() {
  ensure_frontend_build

  export FRONTEND_PORT
  export VITE_API_PROXY_TARGET="${VITE_API_PROXY_TARGET:-http://127.0.0.1:${API_PORT}}"

  echo "Using split-port mode: frontend ${HOST}:${FRONTEND_PORT}, API ${HOST}:${API_PORT}"
  echo "Starting Flask API on ${HOST}:${API_PORT}"
  start_api &
  api_pid=$!

  echo "Starting Vite frontend preview on ${HOST}:${FRONTEND_PORT}, proxying /api to ${VITE_API_PROXY_TARGET}"
  pnpm --filter @workspace/before-we-say-i-do exec vite preview \
    --config vite.config.ts \
    --host "$HOST" \
    --port "$FRONTEND_PORT" \
    --strictPort &
  frontend_pid=$!

  cleanup() {
    kill "$api_pid" "$frontend_pid" 2>/dev/null || true
    wait "$api_pid" "$frontend_pid" 2>/dev/null || true
  }
  trap cleanup EXIT INT TERM

  wait -n "$api_pid" "$frontend_pid"
}

case "$START_MODE" in
  split)
    start_split
    ;;
  single)
    # Backward-compatible mode: Flask serves the API and built frontend on one port.
    API_PORT="${PORT:-$API_PORT}"
    ensure_frontend_build
    start_api
    ;;
  *)
    echo "Unknown START_MODE '$START_MODE'. Use 'split' or 'single'." >&2
    exit 1
    ;;
esac
