# Do We Need to Update Specialist Skills When We Add App Pages?

When django-login-app grows—a new sidebar link, a public charts gallery, another
OpenClaw screen—the question comes up quickly: **should we edit every
`qa/specialists/*/SKILL.md` file?**

This article explains what those files are, what actually changes when routes
change, and a practical rule for when to touch skills versus other QA wiring.

---

## Two different things called “skills”

It is easy to conflate two systems:

| System | Location | Purpose |
|--------|----------|---------|
| **Cursor Agent Skills** | `~/.cursor/skills/` or `.cursor/skills/` | Teach the IDE agent how to work in your editor |
| **OpenClaw specialist playbooks** | `qa/specialists/<name>/SKILL.md` | Teach the local QA harness how a *role* (API, UI, security) should behave |

This project’s testing specialists use the **second** kind. They live in the
repo next to `findings.md` files and OpenClaw scripts under `qa/openclaw/`.

Cursor skills update when you edit Markdown in your skills folder. Specialist
playbooks update when **you** (or a PR) edit `qa/specialists/*/SKILL.md`.
OpenClaw runs do **not** rewrite those playbooks automatically.

---

## What OpenClaw does with specialist `SKILL.md` files

On each specialist run, `run-specialist.py`:

1. **Reads** `qa/specialists/<specialist>/SKILL.md` (or `README.md` as fallback).
2. Injects that text into an Ollama prompt as the specialist “playbook.”
3. Executes HTTP checks against Django (deterministic Python, not the model).
4. Asks the model to triage results.
5. **Appends** new sections to `qa/specialists/<specialist>/findings.md`.

The playbook is **input**. Findings are **output**. That distinction matters
when you add pages: the AI will report bugs in `findings.md`; it will not
append new routes to `SKILL.md` unless a human (or a separate editing task)
does that.

`synthesize.py` then refreshes an index block in `qa/findings.md` by scanning
specialist findings—still without modifying any `SKILL.md`.

---

## Do new pages require `SKILL.md` updates?

**No—not as a mandatory step for every route.**

Specialist skills are meant to be **stable job descriptions**: risk lens,
constraints, output format, tools, and credentials—not a duplicate of your
Next.js route tree. The QA manager charter (`draft-plan.py`) and exploratory
work can reference “new UI under `/charts`” in a round plan without you first
patching five Markdown files.

**Yes—when the new page changes what “good QA” means**, you should update the
relevant specialist skill(s):

- **Auth or session boundaries** — new protected or public routes.
- **Cross-origin or CSRF behavior** — anything that touches cookies or mutating
  API calls from the browser.
- **PII or user-scoped data** — pages that expose one user’s data to others.
- **Operational facts** — local ports (`3000` vs `3002`), preview URLs, required
  env vars. Stale playbook text misleads humans and models alike.
- **Explicit coverage commitments** — “every release must smoke-test `/charts`.”

For a low-risk static page under an existing section, you can ship the feature
and rely on exploratory notes in a plan or PR description. For a **public charts
gallery backed by new APIs**, you should document scope in `api-tester` and
`security-tester` skills and wire automated smoke tests (see below).

---

## What to update instead (often more important than `SKILL.md`)

### 1. Automated UI smoke registry

If you use the in-app testing platform (C-UI agent, test suites), new pages
belong in the **machine-readable** lists, not only in prose skills:

- `frontend/app/api/agents/test-case-blueprints.ts`
- `frontend/app/test-suites/TestSuitesClient.tsx`
- `frontend/app/api/agents/run/route.ts` (C-UI target list and path inference)

Those files define runnable cases like “UI charts page renders.” Without them,
adding `/charts` does not create a button in Test Suites—even if `ui-tester`
SKILL.md mentions charts in passing.

### 2. API and security coverage

New endpoints (e.g. `/api/charts/public/`, `/api/charts/community/`) should
trigger:

- Contract checks (status codes, shapes, auth).
- Security review (public vs authenticated, data leakage across users).

Update `api-tester` / `security-tester` playbooks when the **contract or threat
model** changes. Optionally extend allowed paths in `run-specialist.py` if you
want OpenClaw’s HTTP runner to probe those URLs in a given round.

### 3. Manager and index docs (optional)

- `qa/SKILL.md` — manager triggers and release checklist.
- `qa/specialists/README.md` — roster and conventions.
- Root `README.md` — feature table for humans.

These are helpful for onboarding; they are not required for OpenClaw to run.

---

## A simple decision table

| You added… | Update specialist `SKILL.md`? | Update test blueprints / suites? |
|------------|--------------------------------|----------------------------------|
| New page, same auth model, low risk | Optional | Recommended if you rely on C-UI smoke |
| New **public** page or API | Yes (scope + risks) | Yes |
| New **authenticated** page | Yes if data isolation matters | Yes |
| Copy/port change only | No | Only if assertions check text |
| New Django API route | `api-tester` / `security-tester` | API test cases if you have them |
| Local dev port or host change | `ui-tester` (and README) | Update expected base URLs in runners |

---

## Example: the public `/charts` page

Adding **Charts** under Login App introduced:

- A Next route `/charts` visible **without sign-in**
- New read-only APIs (`/api/charts/public/`, `/api/charts/community/`)
- Authenticated CRUD for personal charts when signed in

Reasonable QA follow-up:

1. **Test suites** — blueprint for `/charts` and “Charts” visible copy (if not
   already present).
2. **`security-tester` / `api-tester` skills** — public endpoints must not leak
   another user’s attempt series; authenticated mutations must stay scoped.
3. **`ui-tester` skill** — optional note that charts are a public-first page;
   sign-in is only needed to create personal charts.
4. **Not required** — rewriting `data-tester` or `exploratory-tester` skills
   unless those roles are chartered to cover charts in every round.

---

## What updates automatically (no skill edit)

| Artifact | Updated by |
|----------|------------|
| `qa/specialists/*/findings.md` | Ollama + `run-specialist.py` (append per round) |
| `qa/findings.md` index block | `synthesize.py` (deterministic) |
| OpenClaw run logs | Scripts under `qa/openclaw/runs/` |

Do not expect new pages to appear in specialist skills because a test run
succeeded. Expect new **bugs and notes** in findings files.

---

## Maintenance habits that scale

1. **Treat `SKILL.md` as policy, not a sitemap.** Put stable rules there; put
   per-release URLs in the round plan (`PLAN-*.json` / charter) or test
   blueprints.
2. **When you add a sidebar link, add a smoke test** in the frontend test
   registry if CI or Test Suites should catch “page forgot to build.”
3. **Review playbooks after security-sensitive merges**, not after every UI
   tweak.
4. **Keep local URLs accurate** in `ui-tester` (port, host) so humans and
   models do not chase the wrong dev server.

---

## Summary

- **Specialist `SKILL.md` files are not auto-updated by AI** during OpenClaw
  runs; only `findings.md` (and related indexes) are.
- **You do not need to edit every specialist skill** each time you add a page.
- **You should edit skills** when risk, auth, public data, or tooling facts
  change—and you should update **test blueprints and suites** when you want
  automated smoke coverage of new routes.
- For most feature work, **test registry + the one or two specialists that own
  the risk** are the highest-leverage updates; the rest of the roster can stay
  as-is until a plan explicitly assigns them new scope.

---

*Part of the django-login-app QA docs. See also `qa/specialists/README.md` and
`qa/openclaw/RUNNER.md`.*
