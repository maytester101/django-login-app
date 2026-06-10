#!/usr/bin/env python3
"""Cross-platform port of reset-fixtures.sh — delete oc_* Django users."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from _oc import REPO_ROOT, username_prefix


def resolve_manage_python() -> Path:
    win = REPO_ROOT / ".venv" / "Scripts" / "python.exe"
    unix = REPO_ROOT / ".venv" / "bin" / "python"
    if os.name == "nt" and win.exists():
        return win
    if unix.exists():
        return unix
    return Path(sys.executable)


def main() -> int:
    prefix = username_prefix()
    if not prefix:
        print("openclaw: empty usernamePrefix in config.local.json; refusing to delete", file=sys.stderr)
        return 2

    python = resolve_manage_python()
    print(f"openclaw: clearing users with username starting with '{prefix}'")

    script = (
        "from django.contrib.auth import get_user_model\n"
        "User = get_user_model()\n"
        f"prefix = {prefix!r}\n"
        "qs = User.objects.filter(username__startswith=prefix)\n"
        "count = qs.count()\n"
        "qs.delete()\n"
        f"print(f\"openclaw: deleted {{count}} user(s) with prefix '{prefix}'\")\n"
    )

    env = os.environ.copy()
    env.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    result = subprocess.run(
        [str(python), "manage.py", "shell", "-c", script],
        cwd=str(REPO_ROOT),
        env=env,
        check=False,
    )
    return result.returncode


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 — CLI entrypoint
        print(f"openclaw: reset-fixtures failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
