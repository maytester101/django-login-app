#!/usr/bin/env bash
# Phase 2 / Phase 8 — delete all Django users whose username starts with
# the OpenClaw prefix (default "oc_"). Other accounts, including any
# created by the Testing Platform's generated cases, are left untouched.

set -euo pipefail
. "$(dirname "$0")/_common.sh"

oc_require_jq
oc_require_python

PREFIX="$(oc_config_value '.usernamePrefix // "oc_"')"

if [ -z "${PREFIX}" ]; then
  echo "openclaw: empty usernamePrefix in config.local.json; refusing to delete" >&2
  exit 2
fi

cd "${OC_REPO_ROOT}"

if [ ! -x .venv/bin/python ]; then
  echo "openclaw: .venv/bin/python not found; activate the project venv first" >&2
  exit 2
fi

echo "openclaw: clearing users with username starting with '${PREFIX}'"

.venv/bin/python manage.py shell <<PY
from django.contrib.auth import get_user_model
User = get_user_model()
prefix = "${PREFIX}"
qs = User.objects.filter(username__startswith=prefix)
count = qs.count()
qs.delete()
print(f"openclaw: deleted {count} user(s) with prefix '{prefix}'")
PY
