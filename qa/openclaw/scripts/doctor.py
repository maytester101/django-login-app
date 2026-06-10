#!/usr/bin/env python3
"""Cross-platform port of doctor.sh — stack + Ollama model checks."""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request

from _oc import django_url, load_config, next_url, ollama_url


def http_status(url: str, timeout: float = 15.0) -> int | None:
    request = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except (urllib.error.URLError, TimeoutError, OSError):
        return None


def fetch_ollama_models(ollama: str) -> set[str]:
    with urllib.request.urlopen(f"{ollama}/api/tags", timeout=10) as response:
        payload = json.loads(response.read().decode("utf-8"))
    names: set[str] = set()
    for entry in payload.get("models") or []:
        if isinstance(entry, dict) and isinstance(entry.get("name"), str):
            names.add(entry["name"])
    return names


def main() -> int:
    config = load_config()
    django = django_url()
    next_u = next_url()
    ollama = ollama_url()

    print("openclaw: doctor")
    print(f"  Django:  {django}")
    print(f"  Next.js: {next_u}")
    print(f"  Ollama:  {ollama}")
    print()

    checks = [
        ("Django  /api/csrf/ returns 200", http_status(f"{django}/api/csrf/") == 200),
        ("Next.js /          returns 200", http_status(f"{next_u}/") == 200),
        ("Ollama  /api/tags  reachable", http_status(f"{ollama}/api/tags") == 200),
    ]

    fail = 0
    for label, ok in checks:
        if ok:
            print(f"  ok   {label}")
        else:
            print(f"  fail {label}")
            fail += 1

    if fail:
        print(f"\nopenclaw: {fail} check(s) failed; aborting before model verification", file=sys.stderr)
        return 1

    try:
        installed = fetch_ollama_models(ollama)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        print(f"openclaw: could not list Ollama models: {exc}", file=sys.stderr)
        return 1

    models = config.get("models") or {}
    required = sorted({str(value).strip() for value in models.values() if str(value).strip()})

    print()
    print("openclaw: required models from config.local.json")

    missing = 0
    for model in required:
        if model in installed:
            print(f"  ok   {model} installed")
        else:
            print(f"  fail {model} NOT installed — run: ollama pull {model}")
            missing += 1

    if missing:
        print(f"\nopenclaw: {missing} model(s) missing", file=sys.stderr)
        return 1

    print()
    print(f"openclaw: doctor passed ({len(checks)} checks, 0 failures)")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 — CLI entrypoint
        print(f"openclaw: doctor failed: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
