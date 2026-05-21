# OpenClaw round 2 — login-app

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

- **R1** (Critical): Logout doesn't invalidate the server-side session due to signed_cookies.
- **R2** (High): Cross-origin CSRF attack possible if CSRF_TRUSTED_ORIGINS is not correctly configured for -web deployment.

## Assignments

### api-tester (2 checks)
- **CSRF enforcement on /api/login/** (Critical) — target `/api/login/`
  - Verify that the endpoint enforces CSRF and returns a 403 when missing or incorrect.
- **Session boundary enforcement on /api/me/** (High) — target `/api/me/`
  - Ensure unauthenticated requests to this route are rejected with a 401.

### security-tester (2 checks)
- **CSRF bypass attempt** (Critical) — target `/api/login/`
  - Attempt to log in without a valid CSRF token and confirm the endpoint rejects it.
- **Cross-origin cookie handling** (High) — target `/`
  - Test if cookies are correctly set with Secure, SameSite=None for cross-origin requests from -web to -api.

### ui-tester (2 checks)
- **Login UI CSRF validation** (Medium) — target `/login`
  - Verify the login form properly validates CSRF tokens in a real browser session.
- **Logout flow verification** (High) — target `/`
  - Confirm that logging out from -web actually invalidates sessions on -api.

### data-tester (2 checks)
- **Login attempt logging fidelity** (Medium) — target `/api/attempts/`
  - Check the `LoginAttempt` table for accurate timestamps, success flags, and no PII leakage.
- **Session invalidation on logout** (Critical) — target `/api/logout/`
  - Ensure that a logout request triggers session revocation in the database.

### exploratory-tester (2 checks)
- **Unusual input handling** (Medium) — target `/api/register/, /api/login/`
  - Test edge cases like long usernames, NUL bytes, and whitespace-only passwords to see if they break anything.
- **Timing attacks on login** (Low) — target `/api/login/`
  - Probe for timing discrepancies between known-good and unknown user logins that could leak info.

## Excluded (already covered by the Testing Platform)

- **/api/csrf/** — Deterministic cases already cover CSRF token issuance.
- **/api/attempts/** — Existing tests ensure accurate logging of login attempts.

## Approval

- [ ] A human has reviewed this charter and is OK to execute it.
- [ ] No assigned check overlaps something already covered by the Testing Platform.
- [ ] All assigned routes use the `oc_` username prefix where accounts are created.

