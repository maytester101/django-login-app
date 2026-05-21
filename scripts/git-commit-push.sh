#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

git status -sb | tee /tmp/git-commit-report.txt
echo "---" | tee -a /tmp/git-commit-report.txt
git diff --stat HEAD | tee -a /tmp/git-commit-report.txt
echo "---" | tee -a /tmp/git-commit-report.txt
git log -3 --oneline | tee -a /tmp/git-commit-report.txt

git add -A
git reset HEAD -- .env config.local.json node_modules db.sqlite3 2>/dev/null || true

if git diff --cached --quiet; then
  echo "NO_CHANGES" | tee -a /tmp/git-commit-report.txt
  exit 0
fi

git commit -m "$(cat <<'EOF'
Add public charts page with community aggregates and optional personal charts.

Charts are visible without sign-in; signed-in users can create and share personal charts.
EOF
)"

git rev-parse HEAD | tee -a /tmp/git-commit-report.txt
git diff-tree --no-commit-id --name-only -r HEAD | wc -l | tee -a /tmp/git-commit-report.txt

git push origin HEAD 2>&1 | tee -a /tmp/git-commit-report.txt
git status -sb | tee -a /tmp/git-commit-report.txt
