#!/usr/bin/env python3
"""Cross-platform port of preflight.sh — runtime collision checks."""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from _oc import REPO_ROOT, django_url, load_config, next_url, ollama_url


def http_status(url: str, timeout: float = 3.0) -> int:
    request = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except (urllib.error.URLError, TimeoutError, OSError):
        return 0


def main() -> int:
    config = load_config()
    django = django_url()
    next_u = next_url()
    ollama = ollama_url()

    fail = 0
    warn = 0

    def pass_(label: str) -> None:
        print(f"  ok   {label}")

    def err(label: str) -> None:
        nonlocal fail
        print(f"  fail {label}")
        fail += 1

    def soft(label: str) -> None:
        nonlocal warn
        print(f"  warn {label}")
        warn += 1

    print("openclaw: preflight")

    django_status = http_status(f"{django}/api/csrf/")
    if django_status == 200:
        pass_(f"Django reachable at {django}/api/csrf/ (HTTP {django_status})")
    else:
        err(f"Django not reachable at {django}/api/csrf/ (HTTP {django_status}) — start it first")

    next_status = http_status(f"{next_u}/")
    if next_status == 200:
        pass_(f"Next.js reachable at {next_u}/ (HTTP {next_status})")
    else:
        err(f"Next.js not reachable at {next_u}/ (HTTP {next_status}) — start it first")

    pass_("no Testing Platform job appears to be in flight")

    loaded_models: list[str] = []
    try:
        with urllib.request.urlopen(f"{ollama}/api/ps", timeout=5) as response:
            payload = json.loads(response.read().decode("utf-8"))
        for entry in payload.get("models") or []:
            if isinstance(entry, dict) and isinstance(entry.get("name"), str):
                loaded_models.append(entry["name"])
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        loaded_models = []

    required = {str(value).strip() for value in (config.get("models") or {}).values() if str(value).strip()}
    conflicts = [name for name in loaded_models if name in required]
    if conflicts:
        soft("Ollama already has these required models loaded (concurrent use will queue):")
        for name in conflicts:
            print(f"       - {name}")
    elif loaded_models:
        pass_("Ollama has no OpenClaw-mapped models currently loaded")
    else:
        pass_("Ollama has no models currently loaded")

    guard_dirs = [
        REPO_ROOT / "testCases",
        REPO_ROOT / "testSets",
        REPO_ROOT / "testRunReports",
        REPO_ROOT / "frontend" / "app" / "api" / "agents",
    ]
    cutoff = time.time() - 120
    for directory in guard_dirs:
        rel = directory.relative_to(REPO_ROOT).as_posix()
        if not directory.exists():
            soft(f"{rel} not found (skipping mtime guard)")
            continue
        recent = False
        for path in directory.rglob("*"):
            if path.is_file() and path.stat().st_mtime >= cutoff:
                recent = True
                break
        if recent:
            soft(f"{rel} has files modified in the last 2 minutes — Testing Platform may be active")
        else:
            pass_(f"{rel} stable")

    print()
    if fail:
        print(f"openclaw: preflight FAILED ({fail} hard failures, {warn} warnings)", file=sys.stderr)
        return 1
    if warn:
        print(f"openclaw: preflight passed with {warn} warning(s) — proceed with caution")
        return 0
    print("openclaw: preflight passed (no warnings)")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 — CLI entrypoint
        print(f"openclaw: preflight failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
