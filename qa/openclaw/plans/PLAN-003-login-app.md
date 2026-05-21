# OpenClaw round 3 — login-app

_Drafted by the local Ollama manager role; review before executing._

## Scope

- `/api/csrf/`
- `/api/login/`
- `/api/register/`
- `/api/logout/`
- `/api/me/`
- `/api/attempts/`
- `/`
- `/register`
- `/attempts`

## Risks

- **R1** (Critical): Logout does not invalidate the server-side session due to signed_cookies configuration.
- **R2** (High): CSRF token enforcement is bypassed for certain attacker postures.

## Assignments

### api-tester (2 checks)
- **Validate logout invalidates session** (Critical) — target `/api/logout/`
  - Ensure that logging out from the UI actually revokes the server-side session.
- **Check CSRF enforcement across origins** (High) — target `/api/login/, /api/register/`
  - Verify that CSRF tokens are correctly enforced when calling API endpoints on a different origin than the frontend.

### security-tester (2 checks)
- **Probe for session fixation attacks** (Critical) — target `/api/csrf/, /api/login/`
  - Attempt to exploit any vulnerabilities that allow an attacker to fixate a user's session ID.
- **Test rate limiting implementation** (High) — target `/api/login/`
  - Brute-force login attempts to see if the system enforces rate limits effectively.

### ui-tester (2 checks)
- **Verify UI behavior after logout** (Critical) — target `/`
  - Check that logging out from the frontend correctly clears all session cookies and redirects to the login page.
- **Test cross-origin cookie handling in browser** (High) — target `/api/csrf/, /api/login/`
  - Ensure that cookies set by the API are accepted by the Next.js frontend when calling endpoints on a different origin.

### data-tester (2 checks)
- **Inspect login attempt logging** (Medium) — target `/api/attempts/`
  - Review the `LoginAttempt` table to ensure that all login attempts are logged accurately with correct timestamps and success flags.
- **Check for sensitive data leakage in logs** (High) — target `/api/login/, /api/register/`
  - Verify that no PII, such as passwords or usernames, is inadvertently logged during authentication processes.

### exploratory-tester (2 checks)
- **Brainstorm and test edge cases** (Medium) — target `/api/register/, /api/login/`
  - Think of unusual input scenarios (e.g., long usernames, special characters) and see how the system handles them.
- **Investigate potential timing attacks** (Low) — target `/api/login/`
  - Probe for any discrepancies in response times that could indicate a vulnerability to timing attacks.

## Excluded (already covered by the Testing Platform)

- **/api/csrf/** — Deterministic cases already cover CSRF token generation and validation.
- **/api/attempts/** — Existing tests ensure accurate logging of login attempts.

## Approval

- [ ] A human has reviewed this charter and is OK to execute it.
- [ ] No assigned check overlaps something already covered by the Testing Platform.
- [ ] All assigned routes use the `oc_` username prefix where accounts are created.

