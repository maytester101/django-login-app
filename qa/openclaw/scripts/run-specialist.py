#!/usr/bin/env python3
"""
Phase 4 — Run one OpenClaw specialist against the local Django backend.

Reasoning (turning the charter slice into concrete HTTP checks, and turning
the execution outcomes into BUG findings) is done with the local Ollama
model mapped to the specialist's role in qa/openclaw/config.local.json.

Execution (the HTTP traffic) is deterministic Python — no LLM ever issues
the network calls.

Usage:
    run-specialist.py <specialist> [--plan PLAN-NNN.json]
                                  [--model qwen2.5:14b]
                                  [--target django|next]
                                  [--max-checks N]

Outputs:
    qa/openclaw/runs/<specialist>-<timestamp>.log
        Full transcript: charter slice + model proposals + HTTP results
        + model findings JSON.
    qa/specialists/<specialist>/findings.md
        Appends a new round section with one BUG-<PREFIX>-NNN entry per
        confirmed failure. ID counter continues from the highest existing
        ID for that prefix.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from _oc import (  # noqa: E402
    ChatMessage,
    OpenClawError,
    OC_DIR,
    REPO_ROOT,
    append_text,
    die,
    django_url,
    extract_first_json,
    log,
    model_for_role,
    next_url,
    ollama_chat,
    read_text_safe,
    session_timestamp,
    username_prefix,
    warn,
    write_text,
)
from _http import HttpResponse, HttpSession  # noqa: E402


SPECIALIST_PREFIX = {
    "api-tester": "API",
    "security-tester": "SEC",
    "ui-tester": "UI",
    "data-tester": "DATA",
    "exploratory-tester": "EXP",
    "charts-tester": "CHARTS",
}

DJANGO_CHECK_PATHS = """
    /api/csrf/  /api/login/  /api/register/  /api/logout/
    /api/me/    /api/attempts/  /
"""

CHARTS_CHECK_PATHS = """
    /api/charts/  /api/charts/public/  /api/charts/community/
    /charts
"""


def allowed_check_paths(specialist: str) -> str:
    if specialist == "charts-tester":
        return DJANGO_CHECK_PATHS + CHARTS_CHECK_PATHS
    return DJANGO_CHECK_PATHS


def check_generation_system(
    specialist: str,
    *,
    prefix: str,
    playbook: str,
    base_url: str,
) -> str:
    path_allowlist = allowed_check_paths(specialist)
    return f"""\
You are the {specialist} for OpenClaw, a local-Ollama QA harness for the
django-login-app. You read the specialist playbook and the charter slice
assigned to you, and output a JSON array of concrete HTTP checks the
deterministic runner can execute against {base_url}.

Rules:
- Output STRICT JSON only. No prose. No markdown fences.
- Output an array (not an object). Each element MUST have these fields:
    "id"              short kebab-case identifier (unique within the array)
    "name"            short title
    "description"     one or two sentences explaining intent
    "method"          one of GET, POST, PATCH, DELETE
    "path"            absolute path starting with "/" (no host)
    "body"            object or null; never use a body on GET requests
    "send_csrf"       boolean; true for mutating endpoints
    "refresh_csrf"    boolean; true if the step should fetch /api/csrf/ first
    "expected_status" integer or null
    "expected_text"   string or null; substring that must appear in the response body
    "severity"        "Critical" | "High" | "Medium" | "Low"
- Use ONLY paths from this set:
{path_allowlist}
- Any username in a body MUST start with "{prefix}" so OpenClaw never
  collides with accounts owned by other systems.
- Do not propose checks that would require browser automation; this
  runner only does HTTP.
- Cap the array at 6 checks.

Specialist playbook:
---
{playbook}
---
"""


CHECK_GENERATION_USER = """\
Charter slice for this round (just your assigned checks):
{slice_json}

Existing findings for the {specialist} (for context — avoid duplicating
already-known BUGs):
---
{prior_findings}
---

Produce the JSON array of concrete HTTP checks now.
"""


FINDINGS_SYSTEM = """\
You are the {specialist} for OpenClaw. You just executed a list of HTTP
checks against http://127.0.0.1:8000. Now triage the results and output
STRICT JSON describing what is a real bug.

Output rules:
- Output STRICT JSON only. No prose. No markdown fences.
- Output an array. Each element MUST have:
    "title"        short bug title
    "severity"     "Critical" | "High" | "Medium" | "Low"
    "check_id"     id of the check that surfaced the issue
    "description"  what was wrong, in plain English
    "expected"     what the runner expected
    "actual"       what the runner actually observed (cite status, body excerpt)
    "repro"        numbered list as a single string with the steps to reproduce
    "suggested_fix" short fix suggestion
- A check that returned the expected status AND expected text is NOT a
  bug. Do not emit a finding for it.
- A check that failed for an OBVIOUSLY transient reason (timeout, connection
  reset) is NOT a bug — skip it.
- Cap the array at 6 entries.

Specialist playbook (for tone and severity calibration):
---
{playbook}
---
"""


FINDINGS_USER = """\
Executed checks (with outcomes) for this round:
{outcomes_json}

Emit the bug-findings JSON array now.
"""


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run one OpenClaw specialist against the local stack.")
    parser.add_argument("specialist", choices=sorted(SPECIALIST_PREFIX.keys()))
    parser.add_argument("--plan", help="Path to a PLAN-*.json file (defaults to newest in qa/openclaw/test-sets/)")
    parser.add_argument("--model", help="Override the specialist model (defaults to config.local.json)")
    parser.add_argument(
        "--target",
        choices=("django", "next"),
        default=None,
        help="Base URL to send HTTP checks to (default: next for charts-tester, else django).",
    )
    parser.add_argument("--max-checks", type=int, default=6)
    parser.add_argument("--timeout", type=float, default=600.0)
    return parser.parse_args()


def find_latest_plan() -> Path:
    candidates = sorted((OC_DIR / "test-sets").glob("PLAN-*.json"))
    if not candidates:
        raise OpenClawError("no plan files found in qa/openclaw/test-sets/")
    return candidates[-1]


def load_charter(plan_path: Path) -> dict:
    try:
        return json.loads(plan_path.read_text("utf-8"))
    except (json.JSONDecodeError, OSError) as exc:
        raise OpenClawError(f"could not read {plan_path}: {exc}") from exc


def load_playbook(specialist: str) -> str:
    base = REPO_ROOT / "qa" / "specialists" / specialist
    for candidate in (base / "SKILL.md", base / "README.md"):
        if candidate.exists():
            return candidate.read_text("utf-8")
    return f"(no playbook found at {base})"


def next_bug_id(specialist: str) -> int:
    prefix = SPECIALIST_PREFIX[specialist]
    findings = REPO_ROOT / "qa" / "specialists" / specialist / "findings.md"
    text = read_text_safe(findings)
    pattern = re.compile(rf"\bBUG-{prefix}-(\d{{3}})\b")
    used = [int(match.group(1)) for match in pattern.finditer(text)]
    return (max(used) + 1) if used else 1


def enforce_username_prefix(body: dict | None) -> dict | None:
    if not isinstance(body, dict):
        return body
    prefix = username_prefix()
    cleaned = dict(body)
    if isinstance(cleaned.get("username"), str):
        username = cleaned["username"]
        if not username.startswith(prefix):
            cleaned["username"] = prefix + re.sub(r"[^A-Za-z0-9_]", "_", username).lower()
    return cleaned


def coerce_checks(raw: object, *, specialist: str, max_checks: int) -> list[dict]:
    if not isinstance(raw, list):
        raise OpenClawError("model output for checks was not a JSON array")
    cleaned: list[dict] = []
    seen_ids: set[str] = set()
    for index, item in enumerate(raw[:max_checks]):
        if not isinstance(item, dict):
            warn(f"skipping non-object check at index {index}")
            continue
        check_id = str(item.get("id") or f"{specialist}-{index + 1:02d}")
        if check_id in seen_ids:
            check_id = f"{check_id}-{index + 1}"
        seen_ids.add(check_id)
        method = str(item.get("method") or "GET").upper()
        path = str(item.get("path") or "/")
        if not path.startswith("/"):
            path = "/" + path
        body = item.get("body")
        if isinstance(body, dict):
            body = enforce_username_prefix(body)
        elif body is not None and not isinstance(body, dict):
            body = None
        cleaned.append(
            {
                "id": check_id,
                "name": str(item.get("name") or check_id),
                "description": str(item.get("description") or ""),
                "method": method,
                "path": path,
                "body": body if isinstance(body, dict) else None,
                "send_csrf": bool(item.get("send_csrf", method != "GET")),
                "refresh_csrf": bool(item.get("refresh_csrf", method != "GET")),
                "expected_status": item.get("expected_status"),
                "expected_text": item.get("expected_text"),
                "severity": str(item.get("severity") or "Medium"),
            }
        )
    return cleaned


def evaluate(check: dict, response: HttpResponse) -> dict:
    expected_status = check.get("expected_status")
    expected_text = check.get("expected_text")
    actual_status = response.status
    actual_excerpt = response.text[:400]

    status_ok = expected_status is None or int(expected_status) == int(actual_status)
    text_ok = (
        expected_text is None
        or (isinstance(expected_text, str) and expected_text in response.text)
    )
    passed = status_ok and text_ok
    return {
        "passed": passed,
        "status_ok": status_ok,
        "text_ok": text_ok,
        "actual_status": actual_status,
        "actual_excerpt": actual_excerpt,
        "elapsed_ms": response.elapsed_ms,
    }


def run_check(session: HttpSession, check: dict) -> dict:
    if check["refresh_csrf"]:
        session.refresh_csrf()
    try:
        response = session.request(
            check["method"],
            check["path"],
            body=check["body"],
            send_csrf=check["send_csrf"],
        )
    except Exception as exc:  # noqa: BLE001
        return {
            "check": check,
            "transport_error": str(exc),
            "passed": False,
            "actual_status": None,
            "actual_excerpt": "",
            "elapsed_ms": 0,
        }
    evaluation = evaluate(check, response)
    return {"check": check, **evaluation, "transport_error": None}


def fallback_findings(outcomes: list[dict], specialist: str) -> list[dict]:
    """Deterministic fallback when the model can't be reached for triage."""

    findings: list[dict] = []
    for outcome in outcomes:
        if outcome.get("passed"):
            continue
        check = outcome["check"]
        actual = (
            f"transport_error={outcome['transport_error']}"
            if outcome.get("transport_error")
            else f"status={outcome.get('actual_status')} text_excerpt={outcome.get('actual_excerpt','')[:160]!r}"
        )
        expected_parts = []
        if check.get("expected_status") is not None:
            expected_parts.append(f"status={check['expected_status']}")
        if check.get("expected_text"):
            expected_parts.append(f"text contains {check['expected_text']!r}")
        findings.append(
            {
                "title": check.get("name") or check.get("id") or "Unnamed check",
                "severity": check.get("severity") or "Medium",
                "check_id": check.get("id"),
                "description": check.get("description") or "Check did not match expectations.",
                "expected": ", ".join(expected_parts) or "(no explicit expectation)",
                "actual": actual,
                "repro": (
                    f"1. {check['method']} {check['path']} "
                    f"with body={json.dumps(check.get('body') or {})}\n"
                    f"2. Observe response."
                ),
                "suggested_fix": "(no LLM triage available — review the runner log for context)",
            }
        )
    return findings


def render_findings_section(
    specialist: str,
    round_number: int,
    model: str,
    findings: list[dict],
    outcomes: list[dict],
    plan_path: Path,
    log_path: Path,
    timestamp: str,
) -> str:
    prefix = SPECIALIST_PREFIX[specialist]
    next_id = next_bug_id(specialist)
    lines: list[str] = []
    lines.append(f"## OpenClaw round {round_number} — {timestamp}")
    lines.append("")
    lines.append(f"**Model:** `ollama/{model}` (local Ollama; no cloud LLM)")
    lines.append(f"**Plan:** `{plan_path.relative_to(REPO_ROOT)}`")
    lines.append(f"**Transcript:** `{log_path.relative_to(REPO_ROOT)}`")
    lines.append("")
    passed = sum(1 for o in outcomes if o.get("passed"))
    failed = sum(1 for o in outcomes if not o.get("passed"))
    lines.append(f"**Checks executed:** {len(outcomes)} ({passed} pass, {failed} fail)")
    lines.append("")

    if not findings:
        lines.append("_No new findings this round._")
        lines.append("")
        return "\n".join(lines) + "\n"

    for finding in findings:
        bug_id = f"BUG-{prefix}-{next_id:03d}"
        next_id += 1
        lines.append(f"### {bug_id} — {finding.get('title','(untitled)')}")
        lines.append("")
        lines.append(f"- **Severity:** {finding.get('severity','Medium')}")
        lines.append(f"- **Check:** `{finding.get('check_id','?')}`")
        lines.append(f"- **Status:** open")
        lines.append("")
        if finding.get("description"):
            lines.append(f"**Description:** {finding['description']}")
            lines.append("")
        if finding.get("expected"):
            lines.append(f"**Expected:** {finding['expected']}")
            lines.append("")
        if finding.get("actual"):
            lines.append(f"**Actual:** {finding['actual']}")
            lines.append("")
        if finding.get("repro"):
            lines.append("**Repro:**")
            lines.append("")
            lines.append("```")
            lines.append(str(finding["repro"]).strip())
            lines.append("```")
            lines.append("")
        if finding.get("suggested_fix"):
            lines.append(f"**Suggested fix:** {finding['suggested_fix']}")
            lines.append("")
    return "\n".join(lines).rstrip() + "\n\n"


def main() -> int:
    args = parse_args()
    specialist = args.specialist
    if args.target is None:
        args.target = "next" if specialist == "charts-tester" else "django"

    try:
        model = args.model or model_for_role(specialist)
    except OpenClawError as exc:
        die(str(exc), code=2)

    plan_path = Path(args.plan).resolve() if args.plan else None
    try:
        if plan_path is None:
            plan_path = find_latest_plan()
        charter = load_charter(plan_path)
    except OpenClawError as exc:
        die(str(exc))

    round_number = int(charter.get("round") or 0)
    slice_checks = (charter.get("assignments") or {}).get(specialist) or []
    log(f"specialist={specialist} model={model} plan={plan_path.relative_to(REPO_ROOT)} round={round_number}")
    log(f"charter slice has {len(slice_checks)} item(s)")

    if not slice_checks:
        log("no checks assigned to this specialist in the charter; nothing to do")
        return 0

    playbook = load_playbook(specialist)
    prior_findings = read_text_safe(
        REPO_ROOT / "qa" / "specialists" / specialist / "findings.md"
    )
    if len(prior_findings) > 4000:
        prior_findings = prior_findings[:4000] + "\n...(truncated)"

    timestamp = session_timestamp()
    transcript_path = OC_DIR / "runs" / f"{specialist}-{timestamp}.log"
    transcript_path.parent.mkdir(parents=True, exist_ok=True)

    def transcribe(label: str, body: str) -> None:
        append_text(transcript_path, f"\n=== {label} ===\n{body}\n")

    transcribe("charter slice", json.dumps(slice_checks, indent=2))

    # ---- Phase 4 step 1: model produces concrete checks ---------------
    base_url = django_url() if args.target == "django" else next_url()
    generation_system = check_generation_system(
        specialist,
        prefix=username_prefix(),
        playbook=playbook[:6000],
        base_url=base_url,
    )
    generation_user = CHECK_GENERATION_USER.format(
        slice_json=json.dumps(slice_checks, indent=2),
        specialist=specialist,
        prior_findings=prior_findings or "(no prior findings)",
    )
    transcribe("model.checks.system", generation_system)
    transcribe("model.checks.user", generation_user)

    try:
        raw_checks = ollama_chat(
            model,
            [
                ChatMessage("system", generation_system),
                ChatMessage("user", generation_user),
            ],
            timeout_seconds=args.timeout,
        )
        transcribe("model.checks.raw", raw_checks)
        proposed = extract_first_json(raw_checks)
        executable = coerce_checks(proposed, specialist=specialist, max_checks=args.max_checks)
    except OpenClawError as exc:
        warn(f"could not get executable checks from model ({exc}); falling back to charter intent")
        transcribe("model.checks.error", str(exc))
        executable = []

    # If the model returned nothing usable, build minimal checks from the
    # charter slice itself so the round still produces evidence.
    if not executable:
        for index, item in enumerate(slice_checks[: args.max_checks]):
            if not isinstance(item, dict):
                continue
            target = str(item.get("target") or "/")
            if not target.startswith("/"):
                target = "/" + target
            executable.append(
                {
                    "id": f"{specialist}-fallback-{index + 1:02d}",
                    "name": item.get("name") or f"fallback {index + 1}",
                    "description": item.get("description") or "",
                    "method": "GET",
                    "path": target,
                    "body": None,
                    "send_csrf": False,
                    "refresh_csrf": False,
                    "expected_status": 200,
                    "expected_text": None,
                    "severity": item.get("severity") or "Medium",
                }
            )

    if not executable:
        log("no executable checks could be derived; aborting without writing findings")
        return 1

    # ---- Phase 4 step 2: execute ------------------------------------
    session = HttpSession(base_url=base_url)
    log(f"executing {len(executable)} check(s) against {base_url}")
    outcomes: list[dict] = []
    for check in executable:
        outcome = run_check(session, check)
        outcomes.append(outcome)
        verdict = "PASS" if outcome.get("passed") else "FAIL"
        transcribe(
            f"http {check['id']} {verdict}",
            json.dumps(outcome, indent=2),
        )
        log(f"  {verdict} {check['method']} {check['path']} -> {outcome.get('actual_status')} ({outcome.get('elapsed_ms')}ms)")

    # ---- Phase 4 step 3: model triages the outcomes -----------------
    findings_system = FINDINGS_SYSTEM.format(
        specialist=specialist,
        playbook=playbook[:4000],
    )
    findings_user = FINDINGS_USER.format(outcomes_json=json.dumps(outcomes, indent=2, default=str))
    transcribe("model.findings.system", findings_system)
    transcribe("model.findings.user", findings_user)

    findings: list[dict] = []
    try:
        raw_findings = ollama_chat(
            model,
            [
                ChatMessage("system", findings_system),
                ChatMessage("user", findings_user),
            ],
            timeout_seconds=args.timeout,
        )
        transcribe("model.findings.raw", raw_findings)
        parsed = extract_first_json(raw_findings)
        if isinstance(parsed, list):
            findings = [item for item in parsed if isinstance(item, dict)]
        else:
            warn("model findings JSON was not an array; falling back to deterministic findings")
    except OpenClawError as exc:
        warn(f"could not get findings from model ({exc}); falling back to deterministic findings")
        transcribe("model.findings.error", str(exc))

    if not findings:
        findings = fallback_findings(outcomes, specialist)

    # ---- Phase 4 step 4: write findings -----------------------------
    section = render_findings_section(
        specialist=specialist,
        round_number=round_number,
        model=model,
        findings=findings,
        outcomes=outcomes,
        plan_path=plan_path,
        log_path=transcript_path,
        timestamp=timestamp,
    )
    findings_path = REPO_ROOT / "qa" / "specialists" / specialist / "findings.md"
    if not findings_path.exists():
        write_text(findings_path, f"# Findings — {specialist}\n\n")
    append_text(findings_path, section)
    log(f"wrote {len(findings)} finding(s) to {findings_path.relative_to(REPO_ROOT)}")
    log(f"transcript: {transcript_path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
