# exploratory-tester findings — django-login-app

_No runs yet. This file will be overwritten on the first `exploratory-tester` dispatch._

See [`SKILL.md`](SKILL.md) for the file structure this specialist produces.
ID prefix: `BUG-EXP-NNN`.
## OpenClaw round 3 — 2026-05-21-15-48-33

**Model:** `ollama/mistral:7b` (local Ollama; no cloud LLM)
**Plan:** `qa/openclaw/test-sets/PLAN-003.json`
**Transcript:** `qa/openclaw/runs/exploratory-tester-2026-05-21-15-48-33.log`

**Checks executed:** 3 (0 pass, 3 fail)

### BUG-EXP-001 — Long username registration

- **Severity:** Medium
- **Check:** `BUG-EXP-1`
- **Status:** open

**Description:** The system does not accept long usernames (e.g., 256 characters).

**Expected:** A successful registration response.

**Actual:** Received a 403 Forbidden response with 'CSRF Failed: CSRF cookie not set.'

**Repro:**

```
1. Send a POST request to '/api/register/' with a username of length 256 characters and a password.
2. Check the response status and text.
```

**Suggested fix:** Update the backend to handle long usernames.

### BUG-EXP-002 — Special characters in username registration

- **Severity:** Medium
- **Check:** `BUG-EXP-2`
- **Status:** open

**Description:** The system does not accept usernames containing special characters (e.g., !@#$%^&*).

**Expected:** A successful registration response.

**Actual:** Received a 403 Forbidden response with 'CSRF Failed: CSRF cookie not set.'

**Repro:**

```
1. Send a POST request to '/api/register/' with a username containing special characters and a password.
2. Check the response status and text.
```

**Suggested fix:** Update the backend to handle usernames containing special characters.

