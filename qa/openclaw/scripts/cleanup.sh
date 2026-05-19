#!/usr/bin/env bash
# Phase 8 — prune transient OpenClaw artefacts at the end of a session.
#
# Deletes only inside qa/openclaw/{runs,logs} and only files older than
# the configured retention window. Never touches files outside this
# directory and never writes to the Testing Platform paths.

set -uo pipefail
. "$(dirname "$0")/_common.sh"

RETENTION_DAYS="${OPENCLAW_RETENTION_DAYS:-7}"

cd "${OC_REPO_ROOT}"

removed_runs=0
removed_logs=0

if [ -d "${OC_DIR}/runs" ]; then
  while IFS= read -r path; do
    [ -n "${path}" ] || continue
    rm -f -- "${path}" && removed_runs=$((removed_runs + 1))
  done < <(find "${OC_DIR}/runs" -type f \
              -not -name ".gitkeep" \
              -not -name "round-*-summary.md" \
              -mtime "+${RETENTION_DAYS}" 2>/dev/null || true)
fi

if [ -d "${OC_DIR}/logs" ]; then
  while IFS= read -r path; do
    [ -n "${path}" ] || continue
    rm -f -- "${path}" && removed_logs=$((removed_logs + 1))
  done < <(find "${OC_DIR}/logs" -type f \
              -not -name ".gitkeep" \
              -mtime "+${RETENTION_DAYS}" 2>/dev/null || true)
fi

echo "openclaw: cleanup (retention=${RETENTION_DAYS}d)"
echo "  removed ${removed_runs} file(s) from qa/openclaw/runs/"
echo "  removed ${removed_logs} file(s) from qa/openclaw/logs/"
echo "  preserved: round-*-summary.md files and .gitkeep"
