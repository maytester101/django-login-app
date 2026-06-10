#!/usr/bin/env python3
"""Cross-platform port of cleanup.sh — prune old OpenClaw logs."""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

from _oc import OC_DIR


def main() -> int:
    retention_days = int(os.environ.get("OPENCLAW_RETENTION_DAYS", "7"))
    cutoff = time.time() - retention_days * 86400

    removed_runs = 0
    removed_logs = 0

    runs_dir = OC_DIR / "runs"
    if runs_dir.is_dir():
        for path in runs_dir.iterdir():
            if not path.is_file():
                continue
            if path.name == ".gitkeep":
                continue
            if path.name.startswith("round-") and path.name.endswith("-summary.md"):
                continue
            if path.stat().st_mtime < cutoff:
                path.unlink(missing_ok=True)
                removed_runs += 1

    logs_dir = OC_DIR / "logs"
    if logs_dir.is_dir():
        for path in logs_dir.iterdir():
            if not path.is_file() or path.name == ".gitkeep":
                continue
            if path.stat().st_mtime < cutoff:
                path.unlink(missing_ok=True)
                removed_logs += 1

    print(f"openclaw: cleanup (retention={retention_days}d)")
    print(f"  removed {removed_runs} file(s) from qa/openclaw/runs/")
    print(f"  removed {removed_logs} file(s) from qa/openclaw/logs/")
    print("  preserved: round-*-summary.md files and .gitkeep")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 — CLI entrypoint
        print(f"openclaw: cleanup failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
