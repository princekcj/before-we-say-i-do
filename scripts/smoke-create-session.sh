#!/usr/bin/env bash
set -euo pipefail

if [ "${1:-}" = "--" ]; then
  shift
fi

BASE_URL="${1:-${LIVE_BASE_URL:-}}"

if [ -z "$BASE_URL" ] || [ "$#" -gt 1 ]; then
  echo "Usage: $0 <base-url>" >&2
  echo "   or: LIVE_BASE_URL=<base-url> $0" >&2
  echo "Example: $0 https://your-app.example.com" >&2
  exit 2
fi

BASE_URL="${BASE_URL%/}"
TMP_RESPONSE="$(mktemp)"
trap 'rm -f "$TMP_RESPONSE"' EXIT

HTTP_STATUS="$({
  curl --silent --show-error --location \
    --request POST "$BASE_URL/api/sessions" \
    --header 'Content-Type: application/json' \
    --data '{"partner1Name":"Smoke Test A","partner2Name":"Smoke Test B"}' \
    --output "$TMP_RESPONSE" \
    --write-out '%{http_code}'
} 2>&1)" || {
  echo "Create-session request failed:" >&2
  echo "$HTTP_STATUS" >&2
  exit 1
}

python3 - "$HTTP_STATUS" "$TMP_RESPONSE" <<'PY'
import json
import sys
import uuid

status = int(sys.argv[1])
path = sys.argv[2]
body = open(path, "r", encoding="utf-8", errors="replace").read()

if status < 200 or status >= 300:
    print(f"Expected a 2xx response from /api/sessions, got HTTP {status}.", file=sys.stderr)
    print(body[:1000], file=sys.stderr)
    sys.exit(1)

try:
    payload = json.loads(body)
except json.JSONDecodeError as exc:
    print("Expected JSON from /api/sessions, but the response was not JSON.", file=sys.stderr)
    print(f"Parse error: {exc}", file=sys.stderr)
    print(body[:1000], file=sys.stderr)
    sys.exit(1)

session_id = payload.get("id") if isinstance(payload, dict) else None
if not session_id:
    print("Expected create-session JSON to include an 'id' field.", file=sys.stderr)
    print(json.dumps(payload, indent=2)[:1000], file=sys.stderr)
    sys.exit(1)

try:
    uuid.UUID(session_id)
except ValueError:
    print(f"Session id was present but was not a UUID: {session_id}", file=sys.stderr)
    sys.exit(1)

print(f"Created session successfully: {session_id}")
PY
