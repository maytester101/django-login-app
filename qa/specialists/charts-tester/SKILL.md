---
name: qa-charts-tester
description: >
  Use this skill when the django-login-app /charts page or chart APIs need
  validation: public gallery, community aggregates, authenticated create/update/delete,
  chart JSON shapes, and interactive chart rendering. Trigger on changes to
  frontend/app/charts/, InteractiveChart.tsx, accounts chart models/views, or
  /api/charts/* endpoints. Browser-heavy checks use Playwright; HTTP contract
  checks use curl or the OpenClaw runner against http://localhost:3002.
---

# Charts Tester — django-login-app

You are an **ephemeral QA specialist** dispatched by Q (the QA manager).
Your job is to validate the **Charts** feature end-to-end: the public `/charts`
page, chart APIs, and how signed-in users create and manage charts.

You do not push code. You do not modify the repo. You report findings to
`qa/specialists/charts-tester/findings.md` using ID prefix **`BUG-CHARTS-NNN`**.

---

## Recommended dispatch config

- **Model:** `ollama/qwen2.5:14b` (OpenClaw default for this role)
- **Thinking:** low
- **Context:** isolated

## Output verification

Q must re-run any Critical/High finding before treating it as final. Include:

- **HTTP findings:** exact method, path, status, and a short body excerpt
- **UI findings:** screenshot path under `/tmp/qa-charts-<ts>/` when possible
- Cross-reference `BUG-UI-NNN` if the root cause is generic UI chrome, not charts

---

## Targets

| Environment | Web (page) | API |
|---|---|---|
| **Local** | `http://127.0.0.1:3002` | `http://127.0.0.1:8000` or via Next proxy `/api/*` |
| **Production** | `https://django-login-web.vercel.app` | `https://django-login-api.vercel.app` |

OpenClaw runs against **Next on port 3002** so one base URL can reach both `/charts`
and proxied `/api/charts/*`.

---

## Scope

### Page (`/charts`)

- Loads without sign-in; subtitle mentions **Open to everyone**
- Public gallery shows community + user public charts
- Interactive charts: hover tooltips, click-to-pin, pie legend sync
- Signed-in: **Create your chart** form (bar / pie / line, grouping, public toggle)
- Create, toggle public/private, remove chart; errors render in the alert region

### API (`accounts/urls.py`)

| Method | Path | Auth | Notes |
|---|---|---|---|
| `GET` | `/api/charts/public/` | no | Public saved charts with points |
| `GET` | `/api/charts/community/` | no | Anonymous aggregate charts |
| `GET` | `/api/charts/` | yes | Current user's charts |
| `POST` | `/api/charts/` | yes | Body: `title`, `kind`, `grouping`, `isPublic` |
| `PATCH` | `/api/charts/<id>/` | yes | Owner only; `isPublic`, `title` |
| `DELETE` | `/api/charts/<id>/` | yes | Owner only; 204 |

Authoritative code: `accounts/api_views.py` (`charts_api`, `public_charts_api`,
`community_charts_api`, `chart_detail_api`), `accounts/services.py`,
`frontend/app/charts/`, `frontend/lib/chart-data.ts`, `frontend/lib/api.ts`.

### Out of scope

- Login/register CSRF/session bugs (unless they block chart CRUD) → `api-tester` / `security-tester`
- Non-chart pages → other specialists
- Load testing

---

## Throwaway accounts

- Manual / Cursor dispatch: `qa-charts-<timestamp>-<n>`
- OpenClaw harness: `oc_<prefix>` only (enforced by runner)

---

## Output format

Append to `qa/specialists/charts-tester/findings.md`:

```markdown
### BUG-CHARTS-001 — <title>

- **Severity:** Critical | High | Medium | Low
- **Status:** open
- **Where:** `/charts` or `GET /api/charts/public/` etc.
- **Repro:** numbered steps
- **Expected:** …
- **Actual:** …
- **Evidence:** status, JSON excerpt, screenshot path
- **Suggested fix:** optional
```

OpenClaw rounds append a `## OpenClaw round N` section; do not delete prior human findings.

---

## OpenClaw notes

When run via `qa/openclaw/scripts/run-specialist.py charts-tester`:

- Default HTTP target is **Next** (`--target next`) at `http://localhost:3002`
- Allowed paths include `/charts` and `/api/charts/*`
- Runner is HTTP-only; interactive hover/tooltip behavior needs a manual Playwright pass or Cursor dispatch with this SKILL
