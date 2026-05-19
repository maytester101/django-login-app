#!/usr/bin/env bash
# Phase 1 — verify the local stack is reachable and every model named in
# config.local.json is installed in the local Ollama daemon.
#
# Exits 0 when all checks pass; non-zero otherwise. Intended to be run at
# the start of every OpenClaw session.

set -euo pipefail
. "$(dirname "$0")/_common.sh"

oc_require_jq

DJANGO_URL="$(oc_django_url)"
NEXT_URL="$(oc_next_url)"
OLLAMA_URL="$(oc_ollama_url)"

pass=0
fail=0

check() {
  local label="$1"; shift
  if "$@"; then
    printf "  \033[32mok  \033[0m %s\n" "${label}"
    pass=$((pass + 1))
  else
    printf "  \033[31mfail\033[0m %s\n" "${label}"
    fail=$((fail + 1))
  fi
}

http_status() {
  curl -fsS -o /dev/null -w "%{http_code}" "$1" 2>/dev/null
}

check_django_csrf() {
  local code
  code="$(http_status "${DJANGO_URL%/}/api/csrf/")" || return 1
  [ "${code}" = "200" ]
}

check_next_root() {
  local code
  code="$(http_status "${NEXT_URL%/}/")" || return 1
  [ "${code}" = "200" ]
}

check_ollama_alive() {
  curl -fsS "${OLLAMA_URL%/}/api/tags" >/dev/null 2>&1
}

echo "openclaw: doctor"
echo "  Django:  ${DJANGO_URL}"
echo "  Next.js: ${NEXT_URL}"
echo "  Ollama:  ${OLLAMA_URL}"
echo

check "Django  /api/csrf/ returns 200" check_django_csrf
check "Next.js /          returns 200" check_next_root
check "Ollama  /api/tags  reachable" check_ollama_alive

if [ "${fail}" -gt 0 ]; then
  echo
  echo "openclaw: ${fail} check(s) failed; aborting before model verification" >&2
  exit 1
fi

installed="$(curl -fsS "${OLLAMA_URL%/}/api/tags" | jq -r '.models[].name' | sort -u)"
required="$(jq -r '.models | to_entries[] | .value' "${OC_CONFIG}" | sort -u)"

echo
echo "openclaw: required models from config.local.json"

missing_count=0
while IFS= read -r model; do
  [ -z "${model}" ] && continue
  if echo "${installed}" | grep -Fxq "${model}"; then
    printf "  \033[32mok  \033[0m %s installed\n" "${model}"
  else
    printf "  \033[31mfail\033[0m %s NOT installed — run: ollama pull %s\n" "${model}" "${model}"
    missing_count=$((missing_count + 1))
  fi
done <<< "${required}"

if [ "${missing_count}" -gt 0 ]; then
  echo
  echo "openclaw: ${missing_count} model(s) missing" >&2
  exit 1
fi

echo
echo "openclaw: doctor passed (${pass} checks, 0 failures)"
