# OpenClaw round 1 — login-app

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

- **R1** (Critical): Auth boundary enforcement must reject unauthenticated callers with 401/403.
- **R2** (Critical): Session + CSRF across origins must be correctly configured for cross-origin requests.

## Assignments

### api-tester (6 checks)
- **CSRF token flow works across origins** (Critical) — target `/api/csrf/`
  - Verify that the CSRF token is properly exchanged and used in cross-origin requests.
- **Login endpoint enforces authentication boundary** (Critical) — target `/api/login/`
  - Test /api/login/ with no session, expired session, wrong CSRF, valid cookie from a different user to ensure proper 401/403 responses.
- **Register endpoint enforces authentication boundary** (Critical) — target `/api/register/`
  - Test /api/register/ with no session, expired session, wrong CSRF, valid cookie from a different user to ensure proper 401/403 responses.
- **Logout endpoint enforces authentication boundary** (Critical) — target `/api/logout/`
  - Test /api/logout/ with no session, expired session, wrong CSRF, valid cookie from a different user to ensure proper 401/403 responses.
- **Me endpoint enforces authentication boundary** (Critical) — target `/api/me/`
  - Test /api/me/ with no session, expired session, wrong CSRF, valid cookie from a different user to ensure proper 401/403 responses.
- **Attempts endpoint enforces authentication boundary** (Critical) — target `/api/attempts/`
  - Test /api/attempts/ with no session, expired session, wrong CSRF, valid cookie from a different user to ensure proper 401/403 responses.

### security-tester (1 check)
- **Session + CSRF across origins** (Critical) — target `/api/csrf/, /api/login/, /api/register/, /api/logout/, /api/me/, /api/attempts/`
  - Verify that cookies are set with Secure and SameSite=None, domain is correctly configured for cross-origin requests.

### ui-tester (1 check)
- **CSRF token flow works in a real browser** (Critical) — target `/, /register, /attempts`
  - Verify that the CSRF token is properly exchanged and used in cross-origin requests from the UI.

### data-tester (0 checks)
- _(no checks assigned this round)_
### exploratory-tester (0 checks)
- _(no checks assigned this round)_
## Excluded (already covered by the Testing Platform)

- **/api/csrf/** — Already covered by deterministic cases.
- **/api/login/** — Already covered by deterministic cases.
- **/api/register/** — Already covered by deterministic cases.
- **/api/logout/** — Already covered by deterministic cases.
- **/api/me/** — Already covered by deterministic cases.
- **/api/attempts/** — Already covered by deterministic cases.

## Approval

- [ ] A human has reviewed this charter and is OK to execute it.
- [ ] No assigned check overlaps something already covered by the Testing Platform.
- [ ] All assigned routes use the `oc_` username prefix where accounts are created.

