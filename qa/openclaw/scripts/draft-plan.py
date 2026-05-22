#!/usr/bin/env python3
"""
Phase 3 — Draft a round charter for OpenClaw testing using the local
Ollama daemon. The manager role is played entirely by a local model
(no cloud LLM, no Claude).

Inputs (read-only):
  qa/SKILL.md
  qa/findings.md
  qa/specialists/*/SKILL.md (or README.md when no SKILL.md)

Outputs:
  qa/openclaw/runs/draft-<timestamp>.json   raw model JSON response
  qa/openclaw/plans/PLAN-<NNN>-login-app.md human-readable charter
  qa/openclaw/test-sets/PLAN-<NNN>.json     machine-readable charter
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _oc import (  # noqa: E402
    ChatMessage,
    OpenClawError,
    OC_DIR,
    REPO_ROOT,
    die,
    extract_first_json,
    log,
    model_for_role,
    ollama_chat,
    read_text_safe,
    session_timestamp,
    write_text,
)


SPECIALISTS = (
    "api-tester",
    "security-tester",
    "ui-tester",
    "data-tester",
    "exploratory-tester",
    "charts-tester",
)

SYSTEM_TEMPLATE = """\
You are Q, the QA manager for the django-login-app project. You operate
under the manager playbook in qa/SKILL.md and dispatch the specialists
listed below.

Your task right now: produce a single round charter for testing the
login app locally. Output STRICT JSON only, conforming to the schema
described in the user message. Do NOT wrap the JSON in markdown fences.
Do NOT add commentary before or after the JSON.

Constraints:
- This round will be executed by the local OpenClaw harness using
  ollama models only. No cloud LLMs. No Claude.
- Username prefix for any account the runner creates is "oc_".
- Routes already covered exhaustively by the existing Testing Platform's
  deterministic cases (frontend/app/api/agents/run/route.ts and
  testSets/TestSet-*/) MUST be listed under
  "excluded_because_covered_by_testing_platform" rather than re-assigned.
- Each check assigned to a specialist MUST be something that specialist
  can plausibly execute against a running Django backend at
  http://127.0.0.1:8000 or a Next.js frontend at http://localhost:3002.

Manager playbook (qa/SKILL.md):
---
{manager_skill}
---

Current findings index (qa/findings.md), for context only:
---
{findings_summary}
---

Available specialists:
{specialist_summaries}
"""


USER_TEMPLATE = """\
Draft round {round_number} of the OpenClaw test plan for the django-login-app.

Output JSON with exactly these top-level keys:

{{
  "round": <integer>,
  "scope": [<route or page string>, ...],
  "risks": [
    {{ "id": "R<n>", "severity": "Critical"|"High"|"Medium"|"Low",
       "description": "<plain text>" }}
  ],
  "assignments": {{
    "<specialist-name>": [
       {{ "name": "<short check title>",
          "description": "<what to do>",
          "target": "<route, page, or DB invariant>",
          "severity": "Critical"|"High"|"Medium"|"Low" }}
    ]
  }},
  "excluded_because_covered_by_testing_platform": [
    {{ "what": "<short>", "reason": "<short>" }}
  ]
}}

Rules:
- The "assignments" object MUST only use specialist names from this set:
  {specialist_list}
- Every check MUST list its severity.
- Every check MUST belong to exactly one specialist.
- If a route is fully covered by the existing Testing Platform's
  deterministic cases, list it under
  "excluded_because_covered_by_testing_platform" instead of assigning a
  check for it.
- Keep "scope" to actual paths from the django-login-app:
  /api/csrf/, /api/login/, /api/register/, /api/logout/, /api/me/,
  /api/attempts/, /api/charts/, /api/charts/public/, /api/charts/community/,
  /, /register, /attempts, /charts
- Output ONLY the JSON object. No prose. No markdown fences.
"""


def load_specialist_summaries() -> str:
    summaries: list[str] = []
    for name in SPECIALISTS:
        skill = REPO_ROOT / "qa" / "specialists" / name / "SKILL.md"
        readme = REPO_ROOT / "qa" / "specialists" / name / "README.md"
        path = skill if skill.exists() else readme
        excerpt = read_text_safe(path).strip()
        if not excerpt:
            excerpt = f"(no skill file found for {name})"
        if len(excerpt) > 1200:
            excerpt = excerpt[:1200] + "\n...(truncated)"
        summaries.append(f"### {name}\n{excerpt}\n")
    return "\n".join(summaries)


def next_round_number(plans_dir: Path) -> int:
    used: list[int] = []
    for entry in plans_dir.glob("PLAN-*-*.md"):
        try:
            used.append(int(entry.name.split("-")[1]))
        except (IndexError, ValueError):
            continue
    return (max(used) + 1) if used else 1


def render_markdown(charter: dict) -> str:
    lines = [
        f"# OpenClaw round {charter.get('round')} — login-app",
        "",
        "_Drafted by the local Ollama manager role; review before executing._",
        "",
        "## Scope",
        "",
    ]
    for path in charter.get("scope") or []:
        lines.append(f"- `{path}`")

    lines += ["", "## Risks", ""]
    for risk in charter.get("risks") or []:
        rid = risk.get("id") or ""
        severity = risk.get("severity") or ""
        description = risk.get("description") or ""
        lines.append(f"- **{rid}** ({severity}): {description}")

    lines += ["", "## Assignments", ""]
    assignments = charter.get("assignments") or {}
    for name in SPECIALISTS:
        checks = assignments.get(name) or []
        lines.append(f"### {name} ({len(checks)} check{'s' if len(checks) != 1 else ''})")
        if not checks:
            lines.append("- _(no checks assigned this round)_")
            continue
        for check in checks:
            title = check.get("name") or "(unnamed)"
            severity = check.get("severity") or ""
            target = check.get("target") or ""
            description = check.get("description") or ""
            lines.append(f"- **{title}** ({severity}) — target `{target}`")
            if description:
                lines.append(f"  - {description}")
        lines.append("")

    excluded = charter.get("excluded_because_covered_by_testing_platform") or []
    if excluded:
        lines += ["## Excluded (already covered by the Testing Platform)", ""]
        for item in excluded:
            lines.append(f"- **{item.get('what','')}** — {item.get('reason','')}")
        lines.append("")

    lines += [
        "## Approval",
        "",
        "- [ ] A human has reviewed this charter and is OK to execute it.",
        "- [ ] No assigned check overlaps something already covered by the Testing Platform.",
        "- [ ] All assigned routes use the `oc_` username prefix where accounts are created.",
        "",
    ]
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Draft an OpenClaw round charter via local Ollama.")
    parser.add_argument(
        "--round",
        type=int,
        default=None,
        help="Round number. Defaults to next available (PLAN-NNN-login-app.md).",
    )
    parser.add_argument(
        "--model",
        default=None,
        help="Override the manager model (defaults to config.local.json -> models.manager).",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=600.0,
        help="Ollama request timeout in seconds (default: 600).",
    )
    args = parser.parse_args()

    try:
        model = args.model or model_for_role("manager")
    except OpenClawError as exc:
        die(str(exc), code=2)

    plans_dir = OC_DIR / "plans"
    runs_dir = OC_DIR / "runs"
    test_sets_dir = OC_DIR / "test-sets"
    plans_dir.mkdir(parents=True, exist_ok=True)
    runs_dir.mkdir(parents=True, exist_ok=True)
    test_sets_dir.mkdir(parents=True, exist_ok=True)

    round_number = args.round or next_round_number(plans_dir)
    log(f"drafting round {round_number} with model {model}")

    manager_skill = read_text_safe(REPO_ROOT / "qa" / "SKILL.md").strip()
    findings_summary = read_text_safe(REPO_ROOT / "qa" / "findings.md").strip()
    if len(findings_summary) > 4000:
        findings_summary = findings_summary[:4000] + "\n...(truncated)"
    specialist_summaries = load_specialist_summaries()

    system_prompt = SYSTEM_TEMPLATE.format(
        manager_skill=manager_skill,
        findings_summary=findings_summary or "(no findings yet)",
        specialist_summaries=specialist_summaries,
    )
    user_prompt = USER_TEMPLATE.format(
        round_number=round_number,
        specialist_list=", ".join(SPECIALISTS),
    )

    try:
        response = ollama_chat(
            model,
            [
                ChatMessage("system", system_prompt),
                ChatMessage("user", user_prompt),
            ],
            timeout_seconds=args.timeout,
        )
    except OpenClawError as exc:
        die(str(exc))

    timestamp = session_timestamp()
    raw_path = runs_dir / f"draft-{timestamp}.json"
    write_text(raw_path, response)
    log(f"raw response saved to {raw_path.relative_to(REPO_ROOT)}")

    try:
        charter = extract_first_json(response)
    except OpenClawError as exc:
        die(f"could not parse model output as JSON ({exc}); see {raw_path.relative_to(REPO_ROOT)}")

    if not isinstance(charter, dict):
        die(f"model produced a non-object JSON payload (got {type(charter).__name__})")

    charter.setdefault("round", round_number)

    plan_md_path = plans_dir / f"PLAN-{round_number:03d}-login-app.md"
    plan_json_path = test_sets_dir / f"PLAN-{round_number:03d}.json"

    write_text(plan_md_path, render_markdown(charter))
    write_text(plan_json_path, json.dumps(charter, indent=2) + "\n")

    log(f"charter (markdown) -> {plan_md_path.relative_to(REPO_ROOT)}")
    log(f"charter (json)     -> {plan_json_path.relative_to(REPO_ROOT)}")
    log("review the markdown plan, then run scripts/run-specialist.py for each specialist")
    return 0


if __name__ == "__main__":
    sys.exit(main())
