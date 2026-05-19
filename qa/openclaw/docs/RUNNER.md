# OpenClaw Runner — what "Run round N" does

When you click **Run round N** on `/openclaw`, the harness executes one full
QA round against your live local stack. This page documents that flow
end-to-end.

## The click → API flow

1. Browser POSTs `{ round: N, phases: [...checked phases] }` to
   `POST /api/openclaw/runs`.
2. The Next.js server returns immediately with a `jobId` and kicks off the
   round in the background (Node `child_process.spawn`).
3. The page polls `GET /api/openclaw/runs/<jobId>` every 2 seconds for
   status + log tail; the log panel auto-scrolls.

## The phases (every checked one runs sequentially in this order)

| # | Phase | Script | What it does | Typical duration |
|---|---|---|---|---|
| 1 | `doctor` | `bash qa/openclaw/scripts/doctor.sh` | HTTP-pings Django `/api/csrf/`, Next `/`, Ollama `/api/tags`; confirms each role's model from `config.local.json` is installed. Hard-fails if anything's missing. | ~100 ms |
| 2 | `preflight` | `bash qa/openclaw/scripts/preflight.sh` | Re-confirms Django + Next reachable, warns if Ollama already has any required model loaded (rounds will queue), warns if `testCases/` / `testSets/` / `testRunReports/` / `frontend/app/api/agents/` was touched in the last 2 min (Testing Platform mid-edit). | ~200 ms |
| 3 | `reset-fixtures` | `bash qa/openclaw/scripts/reset-fixtures.sh` | Deletes every Django user whose username starts with `oc_` so the round starts from a known fixture state. Never touches non-`oc_` accounts. | ~1 s |
| 4 | `draft-plan` | `python3 qa/openclaw/scripts/draft-plan.py N` | Reads `qa/SKILL.md` and every `qa/specialists/*/README.md`, prompts the **manager** Ollama model (default `qwen2.5:14b`) for a JSON charter, writes `qa/openclaw/plans/PLAN-NNN-login-app.md` and `qa/openclaw/test-sets/PLAN-NNN.json`. | ~30 s |
| 5–9 | `specialist:*` (api-tester, security-tester, ui-tester, data-tester, exploratory-tester) | `python3 qa/openclaw/scripts/run-specialist.py <role> PLAN-NNN-login-app.md` | For each role: prompts that role's Ollama model to translate its slice of the charter into concrete HTTP checks; executes them via `_http.py` against `http://127.0.0.1:8000` (CSRF-aware session, no GET-with-body); then prompts the model again to triage results into BUG-XXX-NNN findings appended to `qa/specialists/<role>/findings.md`. Full prompt + response transcript written to `qa/openclaw/runs/<role>-<ts>.log`. | ~60–120 s **each** |
| 10 | `synthesize` | `python3 qa/openclaw/scripts/synthesize.py` | Walks every `qa/specialists/*/findings.md`, extracts each `BUG-PREFIX-NNN` entry, non-destructively rewrites the OpenClaw-managed block of `qa/findings.md` (index table + recent-rounds section). | ~50 ms |
| 11 | `round-summary` | `python3 qa/openclaw/scripts/round-summary.py N` | Aggregates the round-N sections of every specialist's findings into `qa/openclaw/runs/round-NNN-summary.md` with a severity tally. **This file is the one humans read after a round.** | ~50 ms |
| 12 | `cleanup` (off by default) | `bash qa/openclaw/scripts/cleanup.sh` | Prunes per-run transcripts older than 7 days and ad-hoc logs older than 3 days. Never touches committed `round-NNN-summary.md` files. | <100 ms |

## What ends up on disk after a clean round

```
qa/openclaw/plans/PLAN-NNN-login-app.md             (committed; manager's charter)
qa/openclaw/test-sets/PLAN-NNN.json                 (gitignored; structured charter)
qa/openclaw/runs/<jobId>.log                        (gitignored; combined runner log)
qa/openclaw/runs/api-tester-<ts>.log                (gitignored; per-specialist transcript)
qa/openclaw/runs/security-tester-<ts>.log           (etc., one per specialist)
qa/openclaw/runs/round-NNN-summary.md               (committed; the human-readable result)
qa/specialists/<role>/findings.md                   (committed; new BUG-* entries appended)
qa/findings.md                                      (committed; OpenClaw-managed block refreshed)
```

After it finishes, **OpenClaw Reports** in the sidebar will show
`PLAN-NNN-login-app.md` and `round-NNN-summary.md` for inline viewing.

## Total time

Roughly **5–10 minutes for a full default round** — mostly the five
specialist phases (each ~1–2 min depending on Ollama model and
complexity). The Ollama daemon serves one model at a time, so the order
is sequential, not parallel.

## Failure behavior

If any phase exits non-zero, the round stops immediately, marks remaining
phases as `pending`, and the job is `failed`. The error message and the
failed-phase exit code show up in the active-job header. Anything
written before the failure stays on disk (e.g. you can still inspect
the partial log or a draft plan that was created).

## To kick the tires safely first

Untick the five specialist phases and `draft-plan` so only `doctor`,
`preflight`, and `reset-fixtures` are checked — that completes in ~2
seconds, doesn't touch any LLM, and confirms the harness wiring end-to-end.
Then re-check the rest and run the real round.
