# OpenClaw round 6 — login-app

_Drafted by the local Ollama manager role; review before executing._

## Scope

- `/api/csrf/`
- `/api/login/`
- `/api/register/`
- `/api/logout/`
- `/api/me/`
- `/api/attempts/`
- `/api/charts/`
- `/api/charts/public/`
- `/api/charts/community/`

## Risks

- **R1** (Critical): Logout does not invalidate the server-side session due to signed_cookies configuration.
- **R2** (High): Registration usernames are case-insensitive, but login usernames are case-sensitive, leading to potential mismatches.

## Assignments

### api-tester (0 checks)
- _(no checks assigned this round)_
### security-tester (2 checks)
- **Validate logout session invalidation** (Critical) — target `/api/logout/`
  - Ensure that logging out actually revokes the server-side session by checking for session persistence after logout.
- **Check registration and login case sensitivity** (High) — target `['/api/register/', '/api/login/']`
  - Verify that usernames are treated consistently between registration and login processes.

### ui-tester (2 checks)
- **Test cross-origin cookie behavior** (Medium) — target `/`
  - Ensure cookies set by the API are correctly sent to the UI across origins.
- **Verify error rendering in browser** (Low) — target `/register, /attempts`
  - Check that error messages render properly and do not display as [object Object].

### data-tester (2 checks)
- **Inspect login attempt logging fidelity** (Medium) — target `/api/attempts/`
  - Verify that every success and failure is recorded correctly in the database.
- **Check for sensitive data leakage** (High) — target `/api/attempts/`
  - Ensure no PII (like passwords) is logged during authentication attempts.

### exploratory-tester (2 checks)
- **Brainstorm and test weird input scenarios** (Low) — target `['/api/login/', '/api/register/']`
  - Explore unusual or unexpected user inputs to identify potential vulnerabilities.
- **Check for timing attacks on login** (Medium) — target `/api/login/`
  - Probe whether response times differ between unknown users and known users with wrong passwords.

### charts-tester (0 checks)
- _(no checks assigned this round)_
## Excluded (already covered by the Testing Platform)

- **/api/csrf/** — Fully covered by existing deterministic cases.
- **/api/attempts/** — Already exhaustively tested in the Testing Platform's route coverage.

## Approval

- [ ] A human has reviewed this charter and is OK to execute it.
- [ ] No assigned check overlaps something already covered by the Testing Platform.
- [ ] All assigned routes use the `oc_` username prefix where accounts are created.

