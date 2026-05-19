#!/usr/bin/env bash
# Phase 6 — runtime collision checks. Verifies that OpenClaw will not
# step on the existing Testing Platform's toes before a session starts.
#
# Exits 0 when it is safe to proceed; non-zero (and prints the reason)
# otherwise.

set -uo pipefail
. "$(dirname "$0")/_common.sh"
set +e  # we manage failures explicitly via fail/warn counters below

oc_require_jq

OLLAMA_URL="$(oc_ollama_url)"
DJANGO_URL="$(oc_django_url)"
NEXT_URL="$(oc_next_url)"

fail=0
warn=0

pass() { printf "  \033[32mok  \033[0m %s\n" "$1"; }
err()  { printf "  \033[31mfail\033[0m %s\n" "$1"; fail=$((fail + 1)); }
soft() { printf "  \033[33mwarn\033[0m %s\n" "$1"; warn=$((warn + 1)); }

echo "openclaw: preflight"

# ----- service check (port + HTTP-based; safe under any spawn context) -----
# pgrep is unreliable when preflight is invoked from a sandboxed parent
# (e.g. Next.js's child_process.spawn under the OpenClaw UI), so we probe
# the live HTTP endpoints instead. doctor.sh has already done full checks;
# preflight just confirms nothing changed since.
django_status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 "${DJANGO_URL%/}/api/csrf/" 2>/dev/null || echo 000)
if [ "${django_status}" = "200" ]; then
  pass "Django reachable at ${DJANGO_URL%/}/api/csrf/ (HTTP ${django_status})"
else
  err "Django not reachable at ${DJANGO_URL%/}/api/csrf/ (HTTP ${django_status}) — start it first"
fi

next_status=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 "${NEXT_URL%/}/" 2>/dev/null || echo 000)
if [ "${next_status}" = "200" ]; then
  pass "Next.js reachable at ${NEXT_URL%/}/ (HTTP ${next_status})"
else
  err "Next.js not reachable at ${NEXT_URL%/}/ (HTTP ${next_status}) — start it first"
fi

# ----- Testing Platform conversion / run in flight? -----------------------
recent_tp_activity=0
for terminal in /Users/*/.cursor/projects/*/terminals/*.txt; do
  [ -f "${terminal}" ] || continue
  if tail -n 100 "${terminal}" 2>/dev/null | grep -qE "POST /api/agents/(test-cases|test-sets|run) " ; then
    if tail -n 5 "${terminal}" 2>/dev/null | grep -qE "POST /api/agents/(test-cases|test-sets|run) " ; then
      soft "Testing Platform activity recently in ${terminal}"
      recent_tp_activity=$((recent_tp_activity + 1))
    fi
  fi
done
if [ "${recent_tp_activity}" -eq 0 ]; then
  pass "no Testing Platform job appears to be in flight"
fi

# ----- Ollama busy? -------------------------------------------------------
loaded_models=$(curl -fsS "${OLLAMA_URL%/}/api/ps" 2>/dev/null | jq -r '.models[]?.name' 2>/dev/null || true)
if [ -n "${loaded_models}" ]; then
  required="$(jq -r '.models | to_entries[] | .value' "${OC_CONFIG}" | sort -u)"
  conflict=""
  while IFS= read -r m; do
    if echo "${required}" | grep -Fxq "${m}"; then
      conflict="${conflict}${m}\n"
    fi
  done <<< "${loaded_models}"
  if [ -n "${conflict}" ]; then
    soft "Ollama already has these required models loaded (concurrent use will queue):"
    while IFS= read -r m; do
      [ -n "${m}" ] && printf "       - %s\n" "${m}"
    done <<< "$(printf '%b' "${conflict}")"
  else
    pass "Ollama has no OpenClaw-mapped models currently loaded"
  fi
else
  pass "Ollama has no models currently loaded"
fi

# ----- filesystem-watch guard --------------------------------------------
guard_dirs=(
  "testCases"
  "testSets"
  "testRunReports"
  "frontend/app/api/agents"
)
for d in "${guard_dirs[@]}"; do
  full="${OC_REPO_ROOT}/${d}"
  if [ ! -e "${full}" ]; then
    soft "${d} not found (skipping mtime guard)"
    continue
  fi
  modified_recently="$(find "${full}" -type f -mmin -2 2>/dev/null | head -1)"
  if [ -n "${modified_recently}" ]; then
    soft "${d} has files modified in the last 2 minutes — Testing Platform may be active"
  else
    pass "${d} stable"
  fi
done

echo
if [ "${fail}" -gt 0 ]; then
  echo "openclaw: preflight FAILED (${fail} hard failures, ${warn} warnings)" >&2
  exit 1
fi
if [ "${warn}" -gt 0 ]; then
  echo "openclaw: preflight passed with ${warn} warning(s) — proceed with caution"
  exit 0
fi
echo "openclaw: preflight passed (no warnings)"
