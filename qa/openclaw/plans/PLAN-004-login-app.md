# OpenClaw round 4 — login-app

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

- **R1** (Critical): Logout doesn't invalidate the server-side session due to signed_cookies engine.
- **R2** (High): Whitespace-only passwords are accepted during registration and login.

## Assignments

### api-tester (0 checks)
- _(no checks assigned this round)_
### security-tester (2 checks)
- **CSRF bypass attempt** (Critical) — target `/api/login/`
  - Attempt to bypass CSRF protection by sending requests without a valid token.
- **Session invalidation test** (High) — target `/api/logout/`
  - Verify that logging out actually invalidates the server-side session and prevents further login attempts.

### ui-tester (2 checks)
- **UI registration flow** (Medium) — target `/register`
  - Test the full user registration process from start to finish, including error handling and form validation.
- **Login attempt logging** (High) — target `/api/attempts/`
  - Check that every login attempt is accurately logged in the database with correct timestamps and success flags.

### data-tester (2 checks)
- **Username uniqueness enforcement** (Medium) — target `accounts/models.py`
  - Ensure usernames are stored in a case-insensitive manner to prevent duplicate registrations.
- **Password validation rules** (High) — target `accounts/forms.py`
  - Verify that the password field enforces minimum length and complexity requirements as defined by Django's default validators.

### exploratory-tester (1 check)
- **Edge case exploration** (Low) — target `/api/register/`
  - Explore edge cases such as extremely long usernames or passwords, special characters in input fields, and unusual request patterns to uncover potential vulnerabilities.

## Excluded (already covered by the Testing Platform)

- **/api/csrf/** — Deterministic cases already cover CSRF token generation and validation.
- **/api/attempts/** — Existing tests ensure accurate logging of login attempts with correct timestamps and success flags.

## Approval

- [ ] A human has reviewed this charter and is OK to execute it.
- [ ] No assigned check overlaps something already covered by the Testing Platform.
- [ ] All assigned routes use the `oc_` username prefix where accounts are created.

