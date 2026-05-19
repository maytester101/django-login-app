#!/usr/bin/env bash
# Shared helpers for OpenClaw bash scripts. Source this with:
#   . "$(dirname "$0")/_common.sh"

set -euo pipefail

# Resolve repo root regardless of where the script was invoked from.
oc_repo_root() {
  git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel
}

OC_REPO_ROOT="$(oc_repo_root)"
OC_DIR="${OC_REPO_ROOT}/qa/openclaw"
OC_CONFIG="${OC_DIR}/config.local.json"

oc_require_jq() {
  if ! command -v jq >/dev/null 2>&1; then
    echo "openclaw: 'jq' is required but not installed (brew install jq)" >&2
    exit 2
  fi
}

oc_require_python() {
  if [ -x "${OC_REPO_ROOT}/.venv/bin/python" ]; then
    OC_PYTHON="${OC_REPO_ROOT}/.venv/bin/python"
  elif command -v python3 >/dev/null 2>&1; then
    OC_PYTHON="$(command -v python3)"
  else
    echo "openclaw: no python interpreter found (.venv or python3)" >&2
    exit 2
  fi
  export OC_PYTHON
}

oc_config_value() {
  local jq_filter="$1"
  if [ ! -f "${OC_CONFIG}" ]; then
    echo "openclaw: missing ${OC_CONFIG}" >&2
    exit 2
  fi
  jq -r "${jq_filter}" "${OC_CONFIG}"
}

oc_ollama_url() { oc_config_value '.ollamaUrl'; }
oc_django_url() { oc_config_value '.djangoUrl'; }
oc_next_url()   { oc_config_value '.nextUrl'; }

oc_model_for_role() {
  oc_config_value ".models[\"$1\"] // empty"
}
