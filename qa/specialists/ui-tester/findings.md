# ui-tester findings — django-login-app

_No runs yet. This file will be overwritten on the first `ui-tester` dispatch._

See [`SKILL.md`](SKILL.md) for the file structure this specialist produces.
ID prefix: `BUG-UI-NNN`.
## OpenClaw round 3 — 2026-05-21-14-19-38

**Model:** `ollama/gpt-oss:20b` (local Ollama; no cloud LLM)
**Plan:** `qa/openclaw/test-sets/PLAN-003.json`
**Transcript:** `qa/openclaw/runs/ui-tester-2026-05-21-14-19-38.log`

**Checks executed:** 4 (0 pass, 4 fail)

### BUG-UI-001 — Login fails with 400 Invalid username or password

- **Severity:** High
- **Check:** `login-flow`
- **Status:** open

**Description:** The login API returned a 400 error indicating the username or password was invalid, even though the credentials were correct. The username used in the test contains underscores and a trailing "_test" suffix, which does not match the expected format used by the backend.

**Expected:** HTTP 200 OK with a sessionid cookie set

**Actual:** HTTP 400 Bad Request – {"detail":"Invalid username or password."}

**Repro:**

```
1. Open the login page.
2. Enter username "oc_qa_ui_1234567890_test" and password "Password123!".
3. Click the Log In button.
4. Observe the error message and HTTP status.
```

**Suggested fix:** Align the username format between the UI and backend (e.g., use hyphens instead of underscores) or update the backend to accept the current format.

### BUG-UI-002 — Authenticated user not recognized after login

- **Severity:** High
- **Check:** `me-after-login`
- **Status:** open

**Description:** After a successful login, the subsequent call to /api/me/ returned a 403 error stating that authentication credentials were not provided, indicating that the session cookie was not sent with the request.

**Expected:** HTTP 200 OK with the username "qa-ui-1234567890-test" in the response

**Actual:** HTTP 403 Forbidden – {"detail":"Authentication credentials were not provided."}

**Repro:**

```
1. Log in with valid credentials.
2. Immediately navigate to the profile page or refresh the page.
3. Observe that the user is not recognized and a 403 error is returned.
```

**Suggested fix:** Ensure that fetch requests include credentials: 'include' and that the sessionid cookie is set with SameSite=None; Secure so it is sent cross‑origin.

### BUG-UI-003 — Logout request fails due to missing authentication

- **Severity:** Critical
- **Check:** `logout-flow`
- **Status:** open

**Description:** The POST /api/logout/ endpoint returned a 403 error because the request did not include the session cookie, meaning the UI was not sending authentication credentials when attempting to log out.

**Expected:** HTTP 200 OK and the sessionid cookie cleared

**Actual:** HTTP 403 Forbidden – {"detail":"Authentication credentials were not provided."}

**Repro:**

```
1. Log in to the application.
2. Click the Log Out button.
3. Observe the 403 error and that the session cookie remains set.
```

**Suggested fix:** Add credentials: 'include' to the logout fetch call and verify that the sessionid cookie is cleared on response.

### BUG-UI-004 — Session not cleared after logout

- **Severity:** Critical
- **Check:** `me-after-logout`
- **Status:** open

**Description:** After logging out, a call to /api/me/ returned a 403 error instead of the expected 401 Unauthorized, indicating that the session cookie was still present and the backend considered the request authenticated.

**Expected:** HTTP 401 Unauthorized

**Actual:** HTTP 403 Forbidden – {"detail":"Authentication credentials were not provided."}

**Repro:**

```
1. Log in to the application.
2. Click the Log Out button.
3. Immediately call /api/me/ or refresh the page.
4. Observe that the response is 403 instead of 401.
```

**Suggested fix:** Ensure the logout endpoint properly clears the sessionid cookie and that subsequent requests do not include stale authentication credentials.

