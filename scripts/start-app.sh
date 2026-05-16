#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FRONTEND_DIST="artifacts/before-we-say-i-do/dist/public/index.html"
PORT="${PORT:-8000}"
HOST="${HOST:-0.0.0.0}"
WEB_CONCURRENCY="${WEB_CONCURRENCY:-2}"

if [ ! -f "$FRONTEND_DIST" ]; then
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
fi

exec python -m gunicorn \
  --bind "${HOST}:${PORT}" \
  --workers "$WEB_CONCURRENCY" \
  main:app
