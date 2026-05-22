#!/usr/bin/env python3
"""Mark orphaned OpenClaw rounds 4 and 6 as failed; append log notes."""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
JOBS_PATH = REPO / "qa/openclaw/runs/.runner-jobs.json"
ROUND_IDS = {
    "round-006-2026-05-22T12-29-24-837Z",
    "round-004-2026-05-21T22-27-33-913Z",
}
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
ERROR = (
    "Round marked failed manually: ui-tester stuck (Ollama triage hang or orphaned "
    "runner process after server restart)."
)
NOTE = (
    f"\n\n=== ROUND cancelled (manual cleanup {NOW}) ===\n"
    "ui-tester phase aborted; job marked failed in .runner-jobs.json.\n"
)


def fail_stuck_phases(phases: list[dict]) -> None:
    hit_running = False
    for phase in phases:
        if phase["status"] == "running":
            hit_running = True
            phase["status"] = "failed"
            phase["exitCode"] = None
            phase["finishedAt"] = NOW
            phase["message"] = "Cancelled: ui-tester stuck or orphaned."
        elif hit_running and phase["status"] == "pending":
            phase["status"] = "skipped"
            phase["message"] = "Skipped after ui-tester cancellation."


def main() -> int:
    jobs = json.loads(JOBS_PATH.read_text("utf-8"))
    updated = 0
    for job in jobs:
        if job["id"] not in ROUND_IDS or job["status"] != "running":
            continue
        fail_stuck_phases(job["phases"])
        job["status"] = "failed"
        job["finishedAt"] = NOW
        job["error"] = ERROR
        log_path = Path(job["logFile"])
        if log_path.exists():
            with log_path.open("a", encoding="utf-8") as handle:
                handle.write(NOTE)
        updated += 1
        print(f"marked failed: {job['id']}")
    if updated == 0:
        print("no running jobs matched rounds 4/6")
        return 1
    JOBS_PATH.write_text(json.dumps(jobs, indent=2) + "\n", encoding="utf-8")
    print(f"updated {JOBS_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
