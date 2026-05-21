# data-tester findings — django-login-app

_No runs yet. This file will be overwritten on the first `data-tester` dispatch._

See [`SKILL.md`](SKILL.md) for the file structure this specialist produces.
ID prefix: `BUG-DATA-NNN`.
## OpenClaw round 3 — 2026-05-21-15-37-15

**Model:** `ollama/qwen2.5:14b` (local Ollama; no cloud LLM)
**Plan:** `qa/openclaw/test-sets/PLAN-003.json`
**Transcript:** `qa/openclaw/runs/data-tester-2026-05-21-15-37-15.log`

**Checks executed:** 3 (0 pass, 3 fail)

### BUG-DATA-001 — Authentication failure for login attempts

- **Severity:** High
- **Check:** `inspect-login-attempts`
- **Status:** open

**Description:** The API endpoint to inspect login attempts returns a 403 status code indicating that authentication credentials were not provided.

**Expected:** Status: 200, Response body contains 'timestamp'

**Actual:** Status: 403, Response body: {"detail":"Authentication credentials were not provided."}

**Repro:**

```
1. Send a GET request to /api/attempts/
```

**Suggested fix:** Ensure that the endpoint is accessible without requiring authentication or provide proper authentication credentials.

### BUG-DATA-002 — CSRF failure during login

- **Severity:** High
- **Check:** `check-sensitive-data-leakage-login`
- **Status:** open

**Description:** The API endpoint for logging in returns a 403 status code indicating that the CSRF cookie is not set.

**Expected:** Status: 200, Response body does not contain sensitive data

**Actual:** Status: 403, Response body: {"detail":"CSRF Failed: CSRF cookie not set."}

**Repro:**

```
1. Send a POST request to /api/login/ with username and password
```

**Suggested fix:** Ensure that the CSRF token is properly set before making login requests.

### BUG-DATA-003 — CSRF failure during registration

- **Severity:** High
- **Check:** `check-sensitive-data-leakage-register`
- **Status:** open

**Description:** The API endpoint for user registration returns a 403 status code indicating that the CSRF cookie is not set.

**Expected:** Status: 201, Response body does not contain sensitive data

**Actual:** Status: 403, Response body: {"detail":"CSRF Failed: CSRF cookie not set."}

**Repro:**

```
1. Send a POST request to /api/register/ with username and password
```

**Suggested fix:** Ensure that the CSRF token is properly set before making registration requests.

