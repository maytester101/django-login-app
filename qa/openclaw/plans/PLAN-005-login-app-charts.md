# OpenClaw round 5 — charts feature

_Charter for the new `charts-tester` specialist. Review before executing._

## Scope

- `/charts`
- `/api/charts/`
- `/api/charts/public/`
- `/api/charts/community/`
- `/api/csrf/`
- `/api/register/`
- `/api/login/`

## Risks

- **R1** (High): Public chart endpoints leak data that should require authentication, or authenticated CRUD allows cross-user access.
- **R2** (Medium): Charts page renders empty or broken when community/public APIs return valid JSON but points are missing or malformed.
- **R3** (Medium): Invalid kind/grouping accepted by POST /api/charts/ produces 500 or silent bad data.

## Assignments

### charts-tester (6 checks)

- **Charts page renders for guests** (High) — target `/charts`
- **Public charts API without session** (High) — target `/api/charts/public/`
- **Community charts API without session** (High) — target `/api/charts/community/`
- **Authenticated charts list rejected when anonymous** (High) — target `/api/charts/`
- **Create chart after register** (Critical) — target `/api/charts/`
- **Invalid chart kind rejected** (Medium) — target `/api/charts/`

### ui-tester (1 check)

- **Charts interactive UI (manual)** (Medium) — target `/charts` (Playwright; not fully automated by OpenClaw HTTP runner)

### Other specialists

- _(no checks assigned this round)_

## Excluded (already covered by the Testing Platform)

- **ui-page-charts and api-charts-* built-in C-UI cases** — deterministic smoke in `frontend/app/api/agents/run/route.ts`

## Approval

- [ ] Scope matches current `/charts` + chart APIs
- [ ] `charts-tester` assignments are HTTP-runnable via Next on :3002
- [ ] Ready to run: `scripts/run-specialist.py charts-tester --plan qa/openclaw/test-sets/PLAN-005.json`
