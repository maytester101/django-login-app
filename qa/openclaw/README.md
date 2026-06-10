# OpenClaw — local Ollama QA harness

OpenClaw is an Ollama-only QA harness for the django-login-app. It drives the
QA roles defined under `qa/SKILL.md` and `qa/specialists/` using the local
Ollama daemon at `http://127.0.0.1:11434`. **No cloud LLMs are used — no
Claude, no Anthropic, no OpenAI.** Reasoning runs through Ollama; HTTP
execution against the live app runs through Python.

## Directory layout

| Path | Purpose | Tracked in git? |
|---|---|---|
| `config.example.json` | Template config — copy to `config.local.json` and edit | Yes |
| `config.production.json` | Production Vercel targets for local OpenClaw runs — copy to `config.local.json` | Yes |
| `config.local.json` | Local-only model and URL config (per developer) | No |
| `plans/PLAN-NNN-*.md` | Round charters drafted by the manager model and approved by a human | Yes |
| `test-sets/` | Generated check definitions per specialist (JSON) | No |
| `runs/<specialist>-<timestamp>.log` | Raw transcripts of model + HTTP execution | No (only `round-*-summary.md` is committed) |
| `runs/round-NNN-summary.md` | Human-readable round summary | Yes |
| `logs/` | Ad-hoc logs from the harness scripts | No |
| `fixtures/` | Reusable test data the runner injects (currently empty) | Yes (the dir) |
| `scripts/*` | The harness itself (`doctor.sh`, `reset-fixtures.sh`, `preflight.sh`, `draft-plan.py`, `run-specialist.py`, `synthesize.py`, `round-summary.py`, `cleanup.sh`) | Yes |

## Non-interference rules

OpenClaw and the existing Testing Platform (the Next.js UI under
`/test-plans`, `/test-suites`, `/test-runs`, `/testing-reports`) share the
same running Django + Next.js + Ollama services, but **never** the same
files or HTTP endpoints.

| Owned by the Testing Platform — OpenClaw never writes here | OpenClaw writes here instead |
|---|---|
| `testCases/TestPlan-*.md`, `testCases/.test-case-jobs.json` | `qa/openclaw/plans/` |
| `testSets/TestSet-*.json`, `testSets/TestSet-*/` | `qa/openclaw/test-sets/` |
| `testRunReports/*.txt` | `qa/openclaw/runs/` |
| `logs/test-runner.log`, `logs/django-app.log` | `qa/openclaw/logs/` |
| `config.json` (root) | `qa/openclaw/config.local.json` |
| `/api/agents/*` (Next.js Testing Platform API) | OpenClaw scripts only — no POST to those endpoints |

Cross-references between the two systems are done through markdown links
only (e.g. a `cross-ref:` line in `qa/findings.md` pointing at a
`testRunReports/TestRunReport-*` file). Neither system edits the other's
artefacts.

## Test identity

OpenClaw reserves the username prefix `oc_` for every Django account it
creates. `scripts/reset-fixtures.sh` deletes only `oc_*` users — every
other account, including those created by the Testing Platform's generated
cases (e.g. `valid_username`, `existing_username`), is untouched.

## First-time setup

**Local stack** (Django + Next.js on this machine):

```
cp qa/openclaw/config.example.json qa/openclaw/config.local.json
# Edit qa/openclaw/config.local.json to match the models you have installed.
```

**Production Vercel** (Ollama local; HTTP probes hit deployed API + UI):

```
cp qa/openclaw/config.production.json qa/openclaw/config.local.json
# Adjust models.* if your Ollama tags differ from the defaults.
```

Production URLs in `config.production.json`:

- API: `https://django-login-app.vercel.app`
- UI: `https://django-login-web.vercel.app`
- Ollama: `http://127.0.0.1:11434` (always local)

OpenClaw still runs from your machine (`http://127.0.0.1:3000/openclaw`). It does not run on Vercel.

## Windows prerequisites

OpenClaw runs from the Next.js dev server on your PC. You need all of the following:

| Tool | Purpose | Install |
|------|---------|---------|
| **Ollama** | Local LLM (`127.0.0.1:11434`) | [ollama.com](https://ollama.com) |
| **Git for Windows** | Provides `bash.exe` for `doctor.sh` | [git-scm.com](https://git-scm.com/download/win) |
| **jq** | JSON parsing in bash scripts | `winget install jqlang.jq` |
| **Python venv** | Django + OpenClaw Python scripts | `python -m venv .venv` in repo root |

Pull models named in your config (at minimum):

```
ollama pull qwen2.5:14b
ollama pull mistral:7b
```

Ensure `config.local.json` `nextUrl` matches where Next.js runs (default `http://127.0.0.1:3000`).

Quick preflight from PowerShell (repo root):

```powershell
copy qa\openclaw\config.production.json qa\openclaw\config.local.json
python qa\openclaw\scripts\doctor.py
```

On Windows, the OpenClaw UI runner always uses the `.py` scripts (`doctor.py`, `preflight.py`, etc.) so `jq` and Git Bash are not required. You can still run `python qa\openclaw\scripts\doctor.py` manually.

If `doctor.sh` passes, start the UI (`npm run dev` in `frontend/`) and open `http://127.0.0.1:3000/openclaw`.

If the OpenClaw log shows `spawn bash ENOENT`, Git Bash is not visible to Node. Either add
`C:\Program Files\Git\bin` to your user PATH, or set `BASH_PATH` before `npm run dev`:

```powershell
$env:BASH_PATH = "C:\Program Files\Git\bin\bash.exe"
cd frontend
npm run dev -- --hostname 127.0.0.1 --port 3000
```

## Workflow (one round)

```
scripts/doctor.sh                         # Phase 1: stack reachable + models present
scripts/reset-fixtures.sh                 # Phase 2: clear oc_* users
scripts/preflight.sh                      # Phase 6: no Testing Platform job in flight
scripts/draft-plan.py <round>             # Phase 3: Ollama drafts the charter
# review qa/openclaw/plans/PLAN-<round>-*.md
scripts/run-specialist.py api-tester PLAN-<round>-*.md
scripts/run-specialist.py security-tester PLAN-<round>-*.md
scripts/run-specialist.py ui-tester PLAN-<round>-*.md
scripts/run-specialist.py data-tester PLAN-<round>-*.md
scripts/run-specialist.py exploratory-tester PLAN-<round>-*.md
scripts/run-specialist.py charts-tester PLAN-<round>-*.md
scripts/synthesize.py                     # Phase 5: refresh qa/findings.md index
scripts/round-summary.py <round>          # Phase 7: write round summary file
scripts/reset-fixtures.sh                 # Phase 8: clear oc_* users again
scripts/cleanup.sh                        # Phase 8: prune old logs
```

Run specialists serially. They share the same Django DB and the same
Ollama daemon; parallel runs would race on `LoginAttempt` rows and
starve each other for model time.

## Model policy

Local Ollama only. The mapping of role → model lives in
`config.local.json` (uncommitted). The default deployment uses:

| Role | Model |
|---|---|
| manager | `qwen2.5:14b` |
| api-tester | `qwen2.5:14b` |
| security-tester | `qwen2.5:14b` |
| ui-tester | `qwen2.5:14b` |
| data-tester | `qwen2.5:14b` |
| exploratory-tester | `mistral:7b` |
| charts-tester | `qwen2.5:14b` |

`charts-tester` defaults to `--target next` (port 3002) so checks can hit `/charts`
and proxied `/api/charts/*` in one run.

Change the file locally to retarget any role. Models must be installed
via `ollama pull <name>` before use; `scripts/doctor.sh` verifies this.
