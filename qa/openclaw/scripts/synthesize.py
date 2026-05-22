#!/usr/bin/env python3
"""
Phase 5 — Refresh the OpenClaw index block in qa/findings.md.

This script is purely deterministic. It does NOT call any LLM. It scans
every qa/specialists/<name>/findings.md, counts open / verified / wontfix
entries by BUG-<PREFIX>-NNN ID, and rewrites only a fenced block at the
bottom of qa/findings.md:

    <!-- openclaw:index-start -->
    ... auto-generated content ...
    <!-- openclaw:index-end -->

Any human-curated content above that block is left untouched.
"""

from __future__ import annotations

import argparse
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _oc import REPO_ROOT, log, read_text_safe, session_timestamp, write_text  # noqa: E402


SPECIALIST_PREFIX = {
    "api-tester": "API",
    "security-tester": "SEC",
    "ui-tester": "UI",
    "data-tester": "DATA",
    "exploratory-tester": "EXP",
    "charts-tester": "CHARTS",
}


START_MARKER = "<!-- openclaw:index-start -->"
END_MARKER = "<!-- openclaw:index-end -->"


def status_for_entry(block: str) -> str:
    """Return open / verified / fixed / wontfix / in-progress for a finding block."""

    match = re.search(r"\*\*Status:\*\*\s*([A-Za-z\- ]+)", block)
    if not match:
        return "open"
    label = match.group(1).strip().lower()
    if label in {"open", "verified", "fixed", "wontfix", "in-progress"}:
        return label
    return label


def collect_findings() -> dict[str, dict[str, list[str]]]:
    """Return {specialist: {status: [bug-id, ...]}}."""

    out: dict[str, dict[str, list[str]]] = {}
    for specialist, prefix in SPECIALIST_PREFIX.items():
        path = REPO_ROOT / "qa" / "specialists" / specialist / "findings.md"
        text = read_text_safe(path)
        per_status: dict[str, list[str]] = {}
        if not text:
            out[specialist] = per_status
            continue
        # Split on "### ... BUG-PREFIX-NNN" headings. A severity emoji or
        # other decoration may appear between the heading marker and the
        # BUG ID; we accept anything non-newline up to the BUG ID.
        pattern = re.compile(
            rf"^###[^\n]*?(BUG-{prefix}-\d{{3}})\b(.*?)(?=^###[^\n]*?BUG-{prefix}-\d{{3}}\b|\Z)",
            re.DOTALL | re.MULTILINE,
        )
        for match in pattern.finditer(text):
            bug_id = match.group(1)
            block = match.group(2)
            status = status_for_entry(block)
            per_status.setdefault(status, []).append(bug_id)
        out[specialist] = per_status
    return out


def recent_rounds(limit: int = 5) -> list[str]:
    """Return the most recent OpenClaw round headings across all specialists."""

    pattern = re.compile(r"^## OpenClaw round\s+(\d+)\s+— (.+)$", re.MULTILINE)
    headings: list[tuple[int, str, str]] = []
    for specialist in SPECIALIST_PREFIX:
        path = REPO_ROOT / "qa" / "specialists" / specialist / "findings.md"
        text = read_text_safe(path)
        for match in pattern.finditer(text):
            headings.append((int(match.group(1)), match.group(2), specialist))
    headings.sort(key=lambda triple: (triple[0], triple[1]), reverse=True)
    seen: set[tuple[int, str]] = set()
    rows: list[str] = []
    for round_number, timestamp, specialist in headings:
        key = (round_number, timestamp)
        if key in seen:
            continue
        seen.add(key)
        rows.append(f"- round {round_number} — {timestamp} (latest write by `{specialist}`)")
        if len(rows) >= limit:
            break
    return rows


def render_block(findings: dict[str, dict[str, list[str]]]) -> str:
    lines = [
        START_MARKER,
        "",
        "## OpenClaw — auto-generated index",
        "",
        "_This block is written by `qa/openclaw/scripts/synthesize.py`. Do not edit by hand;_",
        "_change the per-specialist findings files instead and re-run the script._",
        "",
        f"_Last generated: {session_timestamp()}_",
        "",
        "| Specialist | Prefix | Open | In-progress | Fixed | Verified | Won't-fix |",
        "|---|---|---:|---:|---:|---:|---:|",
    ]
    totals: Counter[str] = Counter()
    for specialist, prefix in SPECIALIST_PREFIX.items():
        by_status = findings.get(specialist, {})
        row = {
            "open": len(by_status.get("open", [])),
            "in-progress": len(by_status.get("in-progress", [])),
            "fixed": len(by_status.get("fixed", [])),
            "verified": len(by_status.get("verified", [])),
            "wontfix": len(by_status.get("wontfix", [])),
        }
        for key, value in row.items():
            totals[key] += value
        lines.append(
            f"| `{specialist}` | `BUG-{prefix}-NNN` | {row['open']} | {row['in-progress']} | "
            f"{row['fixed']} | {row['verified']} | {row['wontfix']} |"
        )
    lines.append(
        f"| **Total** | | **{totals['open']}** | **{totals['in-progress']}** | "
        f"**{totals['fixed']}** | **{totals['verified']}** | **{totals['wontfix']}** |"
    )

    rounds = recent_rounds()
    if rounds:
        lines.append("")
        lines.append("### Recent OpenClaw rounds")
        lines.append("")
        lines.extend(rounds)

    lines.append("")
    lines.append(END_MARKER)
    return "\n".join(lines) + "\n"


def update_findings(block: str) -> bool:
    path = REPO_ROOT / "qa" / "findings.md"
    existing = read_text_safe(path)
    if not existing:
        log("qa/findings.md is empty; creating a new file with the OpenClaw block")
        write_text(
            path,
            "# QA Findings — django-login-app\n\n"
            "Top-level index. The OpenClaw harness maintains the auto-generated\n"
            "block at the end of this file.\n\n"
            + block,
        )
        return True

    if START_MARKER in existing and END_MARKER in existing:
        pattern = re.compile(
            re.escape(START_MARKER) + r".*?" + re.escape(END_MARKER) + r"\n?",
            re.DOTALL,
        )
        updated = pattern.sub(block, existing, count=1)
    else:
        separator = "" if existing.endswith("\n") else "\n"
        updated = existing + separator + "\n---\n\n" + block

    if updated == existing:
        log("qa/findings.md already matches generated block; no rewrite needed")
        return False

    write_text(path, updated)
    return True


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Refresh the OpenClaw index block in qa/findings.md.")
    parser.add_argument(
        "--print",
        action="store_true",
        help="Print the generated block to stdout instead of writing the file.",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    findings = collect_findings()
    block = render_block(findings)
    if args.print:
        sys.stdout.write(block)
        return 0
    changed = update_findings(block)
    log("qa/findings.md updated" if changed else "qa/findings.md unchanged")
    return 0


if __name__ == "__main__":
    sys.exit(main())
