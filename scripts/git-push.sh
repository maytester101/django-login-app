#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$PWD/.git-push-result.txt"
: > "$OUT"

{
  echo "=== status ==="
  git status -sb
  echo "=== diff stat ==="
  git diff --stat HEAD
  echo "=== log ==="
  git log -3 --oneline
} >>"$OUT" 2>&1

git add -A
git reset HEAD -- .env config.local.json db.sqlite3 node_modules 2>/dev/null || true

if git diff --cached --quiet; then
  echo "NO_CHANGES_TO_COMMIT" >>"$OUT"
else
  echo "=== staged ===" >>"$OUT"
  git diff --cached --stat >>"$OUT" 2>&1
  git commit -m "$(cat <<'EOF'
Fix local dev startup for charts route and improve start-local script.

Prefer next dev on port 3002, detect stale next start, and health-check /charts.
EOF
)" >>"$OUT" 2>&1
  echo "COMMIT=$(git rev-parse HEAD)" >>"$OUT"
  git push origin HEAD >>"$OUT" 2>&1
fi

echo "=== final status ===" >>"$OUT"
git status -sb >>"$OUT" 2>&1
