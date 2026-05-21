#!/bin/bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REPORT="$ROOT/.local-servers.log"
: > "$REPORT"

log() { echo "$*" | tee -a "$REPORT"; }

if lsof -i :8000 -sTCP:LISTEN >/dev/null 2>&1; then
  log "Django already listening on :8000"
else
  log "Starting Django on 127.0.0.1:8000"
  cd "$ROOT"
  if [[ -f .venv/bin/activate ]]; then
    # shellcheck disable=SC1091
    source .venv/bin/activate
  fi
  python manage.py migrate --noinput >>"$REPORT" 2>&1
  nohup python manage.py runserver 127.0.0.1:8000 >>"$REPORT" 2>&1 &
  echo $! >>"$REPORT"
fi

# Always use `next dev` locally so new routes (e.g. /charts) are picked up.
# A stale `next start` production build will 404 on routes added after the last build.
if lsof -i :3002 -sTCP:LISTEN >/dev/null 2>&1; then
  PID="$(lsof -t -i :3002 -sTCP:LISTEN 2>/dev/null | head -1 || true)"
  if [[ -n "${PID:-}" ]] && ps -p "$PID" -o command= 2>/dev/null | grep -q "next start"; then
    log "Stopping stale next start on :3002 (PID $PID)"
    kill "$PID" 2>/dev/null || true
    sleep 1
  else
    log "Next.js already listening on :3002 (dev or OK)"
  fi
fi

if ! lsof -i :3002 -sTCP:LISTEN >/dev/null 2>&1; then
  log "Starting Next.js dev on 0.0.0.0:3002"
  cd "$ROOT/frontend"
  nohup npm run dev -- --hostname 0.0.0.0 --port 3002 >>"$REPORT" 2>&1 &
  echo $! >>"$REPORT"
fi

sleep 6
log "--- health ---"
curl -s -o /dev/null -w "Django /api/csrf/: %{http_code}\n" http://127.0.0.1:8000/api/csrf/ | tee -a "$REPORT"
curl -s -o /dev/null -w "Next /: %{http_code}\n" http://127.0.0.1:3002/ | tee -a "$REPORT"
curl -s -o /dev/null -w "Next /charts: %{http_code}\n" http://127.0.0.1:3002/charts | tee -a "$REPORT"
log "Done. Log: $REPORT"
