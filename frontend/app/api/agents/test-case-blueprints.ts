import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

export type BlueprintStep = {
  step: string;
  expected: string;
  /**
   * Optional regex matched against the failure evidence. The first step whose
   * failureSignal matches is treated as the failed step. If none match, the
   * last step is treated as the failed step.
   */
  failureSignal?: RegExp;
};

export type BlueprintRecommendation = {
  /**
   * Optional regex matched against the evidence. If present and not matched,
   * the recommendation is filtered out. Recommendations without a match are
   * always included as general guidance.
   */
  match?: RegExp;
  message: string;
};

export type TestCaseBlueprint = {
  id: string;
  title: string;
  category: "C-API" | "C-UI" | "generated" | "unknown";
  description: string;
  steps: BlueprintStep[];
  recommendations: BlueprintRecommendation[];
};

const API_AUTH_RECS: BlueprintRecommendation[] = [
  {
    match: /status=200/,
    message:
      "Endpoint returned 200 instead of an auth-required code. Confirm DEFAULT_PERMISSION_CLASSES = IsAuthenticated and that the view does not use AllowAny.",
  },
  {
    match: /status=500/,
    message:
      "Server raised an exception. Check the Django runserver console for the traceback and the matching test runner log lines below.",
  },
  {
    message:
      "Verify accounts/auth.py CsrfEnforcingSessionAuthentication is wired up in REST_FRAMEWORK.DEFAULT_AUTHENTICATION_CLASSES.",
  },
];

export const TEST_CASE_BLUEPRINTS: Record<string, TestCaseBlueprint> = {
  "api-removed-report-endpoint": {
    id: "api-removed-report-endpoint",
    title: "Removed agent report endpoint returns 404",
    category: "C-API",
    description:
      "GET /api/agent-bug-report/ was retired. The endpoint must respond 404 with a JSON body (not an HTML template) so that clients fail closed.",
    steps: [
      { step: "Issue GET /api/agent-bug-report/ unauthenticated.", expected: "Server responds without crashing." },
      { step: "Inspect HTTP status code.", expected: "404 Not Found.", failureSignal: /status=(?!404)\d{3}/ },
      { step: "Inspect response body.", expected: "JSON object — not Django's HTML 404 page." },
    ],
    recommendations: [
      {
        match: /status=200/,
        message:
          "Endpoint still routed and returning data. Remove /api/agent-bug-report/ from accounts/urls.py and delete the corresponding view.",
      },
      {
        match: /status=5\d{2}/,
        message:
          "Server error reaching this URL. Likely an orphan view import. Check accounts/api_views.py and accounts/urls.py for leftover references.",
      },
      {
        message:
          "Ensure accounts/urls.py does not register agent-bug-report and that no template or storage references the endpoint.",
      },
    ],
  },

  "api-me-requires-auth": {
    id: "api-me-requires-auth",
    title: "Unauthenticated /api/me/ is rejected",
    category: "C-API",
    description:
      "/api/me/ exposes the current user. Without a session it must reject with 401 or 403.",
    steps: [
      { step: "Open a fresh session without cookies.", expected: "No sessionid or csrftoken yet." },
      { step: "GET /api/me/.", expected: "Server processes request." },
      { step: "Inspect HTTP status.", expected: "401 Unauthorized or 403 Forbidden.", failureSignal: /status=200/ },
    ],
    recommendations: API_AUTH_RECS,
  },

  "api-attempts-requires-auth": {
    id: "api-attempts-requires-auth",
    title: "Unauthenticated /api/attempts/ is rejected",
    category: "C-API",
    description:
      "Login attempts contain PII. The endpoint must reject anonymous callers with 401/403.",
    steps: [
      { step: "Open a fresh session.", expected: "No auth cookie." },
      { step: "GET /api/attempts/.", expected: "Server processes request." },
      { step: "Inspect HTTP status.", expected: "401 or 403.", failureSignal: /status=200/ },
    ],
    recommendations: API_AUTH_RECS,
  },

  "api-csrf-cors": {
    id: "api-csrf-cors",
    title: "/api/csrf/ returns token and CORS headers",
    category: "C-API",
    description:
      "Front-end bootstraps CSRF protection from this endpoint. The response must include a token and the matching CORS headers for the configured frontend origin.",
    steps: [
      { step: "GET /api/csrf/ with the frontend Origin header.", expected: "HTTP 200." },
      { step: "Read csrfToken from JSON body and Set-Cookie.", expected: "Non-empty csrfToken value." },
      {
        step: "Inspect CORS headers.",
        expected: "Access-Control-Allow-Origin matches Origin and Access-Control-Allow-Credentials is true.",
        failureSignal: /origin=(?!http)/,
      },
    ],
    recommendations: [
      {
        match: /status=(?!200)\d{3}/,
        message: "csrf endpoint not returning 200. Confirm accounts/api_views.csrf is reachable via accounts/urls.py.",
      },
      {
        match: /origin=null|origin=undefined/,
        message:
          "CORS headers missing. Add the frontend origin to CORS_ALLOWED_ORIGINS (settings.py) or set FRONTEND_ORIGIN env var.",
      },
      {
        message:
          "Verify django-cors-headers middleware (CorsMiddleware) is the first entry in MIDDLEWARE and CORS_ALLOW_CREDENTIALS=True.",
      },
    ],
  },

  "api-login-cors-preflight": {
    id: "api-login-cors-preflight",
    title: "CORS preflight /api/login/ succeeds",
    category: "C-API",
    description:
      "Browsers send an OPTIONS preflight before POSTing JSON. It must succeed without auth.",
    steps: [
      { step: "Send OPTIONS /api/login/ with Access-Control-Request-Method=POST.", expected: "Server processes preflight." },
      { step: "Inspect HTTP status.", expected: "200 OK.", failureSignal: /status=(?!200)\d{3}/ },
    ],
    recommendations: [
      {
        match: /status=403/,
        message:
          "Preflight blocked. Ensure CorsMiddleware is loaded BEFORE CsrfViewMiddleware in settings.MIDDLEWARE and the frontend origin is whitelisted.",
      },
      {
        match: /status=404/,
        message: "/api/login/ URL is not routed. Check accounts/urls.py and that the API is mounted on /api/.",
      },
      { message: "Confirm CORS_ALLOWED_ORIGINS includes the frontend origin used in the test." },
    ],
  },

  "api-invalid-login": {
    id: "api-invalid-login",
    title: "Invalid login is rejected with JSON detail",
    category: "C-API",
    description:
      "POSTing bad credentials must return 400 with a JSON {detail: ...} body — never 200 and never an HTML page.",
    steps: [
      { step: "Refresh CSRF.", expected: "csrfToken populated." },
      { step: "POST /api/login/ with username/password that do not exist.", expected: "Server reaches authentication." },
      {
        step: "Inspect response.",
        expected: "Status 400 and JSON object with a string 'detail' field.",
        failureSignal: /status=(?!400)\d{3}|body=(?!.*detail)/,
      },
    ],
    recommendations: [
      {
        match: /status=200/,
        message:
          "Login accepted invalid credentials. Verify accounts/services.authenticate_user actually calls django.contrib.auth.authenticate and returns None on failure.",
      },
      {
        match: /status=500/,
        message: "Server error during login. Check Django logs for a traceback in services.authenticate_user.",
      },
      {
        match: /body=(?!.*detail)/,
        message: "Response is not the expected JSON shape. Return Response({'detail': ...}, status=400) from login_api.",
      },
    ],
  },

  "api-register-valid-user": {
    id: "api-register-valid-user",
    title: "Valid registration creates user",
    category: "C-API",
    description:
      "POST /api/register/ with valid credentials must create the user and respond 201 with the username.",
    steps: [
      { step: "Refresh CSRF.", expected: "csrfToken populated." },
      { step: "POST /api/register/ with a fresh username + password.", expected: "Server creates user." },
      {
        step: "Inspect response.",
        expected: "Status 201 and {username: ...} body matching the requested name.",
        failureSignal: /status=(?!201)\d{3}/,
      },
    ],
    recommendations: [
      {
        match: /status=400/,
        message:
          "Validation rejected. Check password validators in settings.AUTH_PASSWORD_VALIDATORS and accounts/services.register_user for stricter rules than the test expects.",
      },
      {
        match: /status=500/,
        message: "Server error during registration. Confirm DB migrations have run and DATABASE_URL is reachable.",
      },
      {
        message:
          "Ensure register_api returns status=201 and Response({'username': user.username}) on success.",
      },
    ],
  },

  "api-me-current-user": {
    id: "api-me-current-user",
    title: "/api/me/ returns current user after login",
    category: "C-API",
    description: "After a successful registration/login, /api/me/ must return {username: ...}.",
    steps: [
      { step: "Register + log in a fresh user.", expected: "Session cookie issued." },
      { step: "GET /api/me/ with that session.", expected: "Status 200." },
      {
        step: "Inspect body.",
        expected: "{username: <expected name>}.",
        failureSignal: /status=(?!200)\d{3}/,
      },
    ],
    recommendations: [
      {
        match: /status=401|status=403/,
        message:
          "Session not persisted. Check SESSION_COOKIE_SAMESITE / SECURE settings — they must allow the test client cookies.",
      },
      { message: "Confirm me() returns request.user.username inside accounts/api_views.py." },
    ],
  },

  "api-attempts-scoped": {
    id: "api-attempts-scoped",
    title: "/api/attempts/ returns scoped attempts",
    category: "C-API",
    description: "Logged-in users see their own login attempt history (and only their own).",
    steps: [
      { step: "Register + log in a user.", expected: "At least one attempt recorded." },
      { step: "GET /api/attempts/.", expected: "Status 200 with array body." },
      {
        step: "Verify every row.username equals current user.",
        expected: "All rows scoped to the logged-in user.",
        failureSignal: /count=0|username=/,
      },
    ],
    recommendations: [
      {
        match: /count=0/,
        message:
          "Attempts list is empty. services.record_login_attempt may not be called after auth events. Check accounts/services.authenticate_user and register_user.",
      },
      {
        message:
          "Confirm services.serialize_attempts filters by user=request.user and returns the expected fields.",
      },
    ],
  },

  "api-duplicate-username": {
    id: "api-duplicate-username",
    title: "Duplicate username is rejected",
    category: "C-API",
    description:
      "Registering an already-existing username must return 400 with the exact message expected by the UI.",
    steps: [
      { step: "Register username X.", expected: "Status 201." },
      { step: "Register username X again.", expected: "Server rejects." },
      {
        step: "Inspect response.",
        expected: "Status 400 and body contains 'That username is already taken.'",
        failureSignal: /status=(?!400)\d{3}|body=(?!.*already taken)/,
      },
    ],
    recommendations: [
      {
        match: /status=(?:200|201)/,
        message:
          "Duplicate user was created. Add a uniqueness check in services.register_user before User.objects.create_user.",
      },
      {
        match: /body=(?!.*already taken)/,
        message:
          "Error message mismatch. Make services.register_user raise ValidationError('That username is already taken.') so register_api returns it as detail.",
      },
    ],
  },

  "api-logout-requires-csrf": {
    id: "api-logout-requires-csrf",
    title: "Logout without CSRF is rejected",
    category: "C-API",
    description: "POST /api/logout/ without an X-CSRFToken header must be blocked by CsrfViewMiddleware.",
    steps: [
      { step: "Log in to obtain a session cookie.", expected: "Session active." },
      { step: "POST /api/logout/ without an X-CSRFToken header.", expected: "Middleware rejects." },
      {
        step: "Inspect HTTP status.",
        expected: "403 Forbidden.",
        failureSignal: /status=(?!403)\d{3}/,
      },
    ],
    recommendations: [
      {
        match: /status=204|status=200/,
        message:
          "CSRF check bypassed. Verify REST_FRAMEWORK.DEFAULT_AUTHENTICATION_CLASSES uses CsrfEnforcingSessionAuthentication and that logout_api is NOT decorated with @csrf_exempt.",
      },
      {
        message: "Confirm CsrfEnforcingSessionAuthentication enforces CSRF even before authenticate() resolves a user.",
      },
    ],
  },

  "api-logout-with-csrf": {
    id: "api-logout-with-csrf",
    title: "Logout with CSRF succeeds",
    category: "C-API",
    description: "POST /api/logout/ with a valid CSRF token must respond 204 No Content.",
    steps: [
      { step: "Log in, then refresh CSRF.", expected: "csrfToken populated." },
      { step: "POST /api/logout/ with X-CSRFToken.", expected: "Server logs the user out." },
      { step: "Inspect HTTP status.", expected: "204 No Content.", failureSignal: /status=(?!204)\d{3}/ },
    ],
    recommendations: [
      {
        match: /status=403/,
        message:
          "Token rejected. CSRF cookie likely rotated by login. Refresh /api/csrf/ between login and logout.",
      },
      { message: "Confirm logout_api returns status=204 (HTTP_204_NO_CONTENT) after django.contrib.auth.logout." },
    ],
  },

  "api-login-after-logout": {
    id: "api-login-after-logout",
    title: "Valid login succeeds after logout",
    category: "C-API",
    description: "After logging out, the same credentials must still log the user back in (no soft-locks).",
    steps: [
      { step: "Log out.", expected: "204 returned." },
      { step: "Refresh CSRF.", expected: "Fresh token." },
      { step: "POST /api/login/ with the same credentials.", expected: "Status 200 + matching username.", failureSignal: /status=(?!200)\d{3}/ },
    ],
    recommendations: [
      {
        match: /status=400/,
        message:
          "Login is being rejected. Check whether services.authenticate_user blocks the user after a logout (no such logic should exist).",
      },
      { message: "Verify session cookie is cleared on logout and a fresh CSRF token is fetched before re-login." },
    ],
  },

  "api-second-user-register": {
    id: "api-second-user-register",
    title: "Second user registration succeeds",
    category: "C-API",
    description: "Registration must work for a second, distinct user in a fresh session.",
    steps: [
      { step: "Open a new session.", expected: "No cookies." },
      { step: "Refresh CSRF.", expected: "Fresh csrfToken." },
      { step: "POST /api/register/ with a different username.", expected: "Status 201.", failureSignal: /status=(?!201)\d{3}/ },
    ],
    recommendations: [
      {
        match: /status=400/,
        message:
          "Second registration rejected. Check uniqueness or rate-limiting logic in services.register_user — only an existing username should fail.",
      },
      { message: "Ensure no global rate limit applies to /api/register/." },
    ],
  },

  "api-attempts-isolated": {
    id: "api-attempts-isolated",
    title: "Attempts are isolated by user",
    category: "C-API",
    description: "A second user must see only their own attempts, never the first user's.",
    steps: [
      { step: "Register and log in user A.", expected: "A has attempts." },
      { step: "Register and log in user B in a separate session.", expected: "B has their own attempts." },
      {
        step: "GET /api/attempts/ as user B and verify every row.username == B.",
        expected: "Only B's attempts present.",
        failureSignal: /count=0|username=/,
      },
    ],
    recommendations: [
      {
        message:
          "Filter LoginAttempt.objects by user=request.user inside services.serialize_attempts; never return all rows.",
      },
    ],
  },

  // C-UI page renders
  "ui-page-sign-in": uiPageBlueprint("ui-page-sign-in", "/", "Sign in"),
  "ui-page-register": uiPageBlueprint("ui-page-register", "/register", "Create account"),
  "ui-page-testing-dashboard": uiPageBlueprint(
    "ui-page-testing-dashboard",
    "/testing-dashboard",
    "Testing Dashboard",
  ),
  "ui-page-test-suites": uiPageBlueprint("ui-page-test-suites", "/test-suites", "Test Suites"),
  "ui-page-testing-reports": uiPageBlueprint(
    "ui-page-testing-reports",
    "/testing-reports",
    "Testing reports",
  ),
  "ui-page-test-plans": uiPageBlueprint("ui-page-test-plans", "/test-plans", "Create Test Plans"),

  "ui-invalid-login-error": {
    id: "ui-invalid-login-error",
    title: "Invalid login backend returns UI error message",
    category: "C-UI",
    description:
      "The UI relies on the backend returning the literal 'Invalid username or password.' message to render its error toast.",
    steps: [
      { step: "Refresh CSRF.", expected: "csrfToken populated." },
      { step: "POST /api/login/ with bogus credentials.", expected: "Server rejects." },
      {
        step: "Inspect response.",
        expected: "Status 400 and body includes 'Invalid username or password.'",
        failureSignal: /status=(?!400)\d{3}|body=(?!.*Invalid username)/,
      },
    ],
    recommendations: [
      {
        match: /body=(?!.*Invalid username)/,
        message:
          "UI string drift. Make login_api return Response({'detail': 'Invalid username or password.'}, status=400) exactly.",
      },
      {
        match: /status=200/,
        message: "Bad credentials accepted. Check services.authenticate_user — it must return None for invalid creds.",
      },
    ],
  },

  "ui-register-user": {
    id: "ui-register-user",
    title: "Registration flow backend creates throwaway user",
    category: "C-UI",
    description: "Used by the UI registration flow. Must return 201 for a fresh user.",
    steps: [
      { step: "Refresh CSRF.", expected: "csrfToken populated." },
      { step: "POST /api/register/ with a new username.", expected: "Status 201." },
      {
        step: "Inspect status.",
        expected: "Exactly 201.",
        failureSignal: /status=(?!201)\d{3}/,
      },
    ],
    recommendations: [
      {
        match: /status=400/,
        message:
          "Registration rejected. Check password validators and any custom register_user logic for unexpected rejections.",
      },
    ],
  },

  "ui-duplicate-username-error": {
    id: "ui-duplicate-username-error",
    title: "Duplicate username backend returns UI error message",
    category: "C-UI",
    description:
      "The UI shows 'That username is already taken.' verbatim. Backend must surface that exact string.",
    steps: [
      { step: "Refresh CSRF + register the username.", expected: "Status 201 first time." },
      { step: "Re-register the same username with a different password.", expected: "Server rejects." },
      {
        step: "Inspect response.",
        expected: "Status 400 and body contains 'That username is already taken.'",
        failureSignal: /status=(?!400)\d{3}|body=(?!.*already taken)/,
      },
    ],
    recommendations: [
      {
        match: /body=(?!.*already taken)/,
        message:
          "Message mismatch. Make services.register_user raise ValidationError('That username is already taken.') so the message reaches the UI unchanged.",
      },
    ],
  },

  "ui-attempts-data": {
    id: "ui-attempts-data",
    title: "Attempts data available for UI table",
    category: "C-UI",
    description:
      "After login, /api/attempts/ must return a non-empty array so the UI table has data to render.",
    steps: [
      { step: "Log in.", expected: "Session active." },
      { step: "GET /api/attempts/.", expected: "Status 200 + JSON array." },
      {
        step: "Inspect length.",
        expected: "At least 1 row.",
        failureSignal: /count=0/,
      },
    ],
    recommendations: [
      {
        match: /count=0/,
        message:
          "No attempts recorded. Confirm services.record_login_attempt is invoked from authenticate_user and register_user.",
      },
    ],
  },

  "ui-logout-flow": {
    id: "ui-logout-flow",
    title: "Logout flow backend succeeds",
    category: "C-UI",
    description: "The UI logout button hits /api/logout/ with CSRF and expects 204.",
    steps: [
      { step: "Log in, refresh CSRF.", expected: "Session and token ready." },
      { step: "POST /api/logout/ with X-CSRFToken.", expected: "Server logs user out." },
      {
        step: "Inspect HTTP status.",
        expected: "204 No Content.",
        failureSignal: /status=(?!204)\d{3}/,
      },
    ],
    recommendations: [
      {
        match: /status=403/,
        message:
          "CSRF token rotated by login. The UI fetches /api/csrf/ between login and logout — ensure that flow still works.",
      },
      { message: "Confirm logout_api returns status=204 from accounts/api_views.py." },
    ],
  },
};

function uiPageBlueprint(id: string, path: string, expectedText: string): TestCaseBlueprint {
  return {
    id,
    title: `${path} renders expected content`,
    category: "C-UI",
    description: `GET ${path} from the Next.js server must return HTTP 200 and the page body must contain the marker text "${expectedText}".`,
    steps: [
      { step: `GET ${path}.`, expected: "HTTP 200." },
      {
        step: "Inspect HTML body.",
        expected: `Body contains "${expectedText}".`,
        failureSignal: /status=(?!200)\d{3}|expected=/,
      },
    ],
    recommendations: [
      {
        match: /status=404/,
        message: `Route missing. Ensure frontend/app${path === "/" ? "" : path}/page.tsx exists and is exported as default.`,
      },
      {
        match: /status=5\d{2}/,
        message:
          "Server error during render. Check the Next.js dev server output for a stack trace.",
      },
      {
        message: `If the page exists, confirm the heading or marker text "${expectedText}" is still rendered (not changed by a recent edit).`,
      },
    ],
  };
}

const FALLBACK_BLUEPRINT: TestCaseBlueprint = {
  id: "",
  title: "",
  category: "unknown",
  description:
    "No structured blueprint is registered for this test case yet. See evidence and runner log below.",
  steps: [
    {
      step: "Run the test case.",
      expected: "PASS line in the report.",
    },
  ],
  recommendations: [
    {
      message:
        "Add a blueprint entry in frontend/app/api/agents/test-case-blueprints.ts for this test id so future failures get a descriptive report.",
    },
  ],
};

function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readStringSafe(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readArraySafe(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

async function buildGeneratedBlueprint(
  repoRoot: string,
  generatedId: string,
): Promise<TestCaseBlueprint | null> {
  const match = generatedId.match(/^generated:([^:]+):(.+)$/);
  if (!match) return null;
  const [, folder, caseId] = match;
  const folderPath = resolve(repoRoot, "testSets", folder);

  let entries: string[];
  try {
    entries = await readdir(folderPath);
  } catch {
    return null;
  }

  for (const entry of entries.filter((name) => name.endsWith(".json"))) {
    let parsed: unknown;
    try {
      const content = await readFile(resolve(folderPath, entry), "utf8");
      parsed = parseJsonSafe(content);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== "object") continue;
    const wrapper = parsed as { case?: Record<string, unknown> };
    const caseObj = wrapper.case;
    if (!caseObj || typeof caseObj !== "object") continue;
    const rawId = readStringSafe((caseObj as Record<string, unknown>).id) || entry;
    if (rawId !== caseId) continue;

    const stepsField = readArraySafe((caseObj as Record<string, unknown>).steps);
    const purpose =
      readStringSafe((caseObj as Record<string, unknown>).purpose) ||
      readStringSafe((caseObj as Record<string, unknown>).description);
    const expected = readStringSafe((caseObj as Record<string, unknown>).expected);
    const method =
      readStringSafe((caseObj as Record<string, unknown>).method).toUpperCase() || "GET";
    const path = readStringSafe((caseObj as Record<string, unknown>).path);
    const expectedStatus = (caseObj as Record<string, unknown>).expectedStatus;
    const expectedText = readStringSafe((caseObj as Record<string, unknown>).expectedText);

    const steps: BlueprintStep[] = stepsField.length
      ? stepsField.map((step, index) => ({
          step: typeof step === "string" ? step : `Step ${index + 1}`,
          expected: index === stepsField.length - 1 ? expected || "See test case definition." : "",
        }))
      : [
          { step: `${method} ${path || "(no path)"}`, expected: "Server processes request." },
          {
            step: "Inspect response.",
            expected: [
              expectedStatus != null ? `status=${expectedStatus}` : null,
              expectedText ? `body contains "${expectedText}"` : null,
              !expectedStatus && !expectedText ? expected : null,
            ]
              .filter(Boolean)
              .join(" and ") || "Matches expected outcome.",
            failureSignal: /status=|expected=/,
          },
        ];

    const recommendations: BlueprintRecommendation[] = [
      {
        match: /status=5\d{2}/,
        message:
          "Server returned 5xx. Inspect the Django/Next.js console for a traceback near the time of the failed test.",
      },
      {
        match: /status=4\d{2}/,
        message:
          "Request rejected by the server. Verify the request body, CSRF token, or path matches what the endpoint expects.",
      },
      {
        message: `Open testSets/${folder}/${entry} to review the generated case definition.`,
      },
    ];

    return {
      id: generatedId,
      title: readStringSafe((caseObj as Record<string, unknown>).label) || rawId,
      category: "generated",
      description:
        purpose ||
        `Generated test case from testSets/${folder}. ${method} ${path || "(no path)"}.`,
      steps,
      recommendations,
    };
  }

  return null;
}

export async function getBlueprint(
  repoRoot: string,
  id: string,
  name: string,
): Promise<TestCaseBlueprint> {
  if (id && TEST_CASE_BLUEPRINTS[id]) {
    return TEST_CASE_BLUEPRINTS[id];
  }
  if (id.startsWith("generated:")) {
    const generated = await buildGeneratedBlueprint(repoRoot, id);
    if (generated) return generated;
  }
  return {
    ...FALLBACK_BLUEPRINT,
    id: id || name,
    title: name || id || "Unknown test case",
  };
}

export function selectFailedStepIndex(
  blueprint: TestCaseBlueprint,
  evidence: string,
): number {
  for (let i = 0; i < blueprint.steps.length; i += 1) {
    const signal = blueprint.steps[i].failureSignal;
    if (signal && signal.test(evidence)) {
      return i;
    }
  }
  return blueprint.steps.length - 1;
}

export function selectRecommendations(
  blueprint: TestCaseBlueprint,
  evidence: string,
): string[] {
  const matched: string[] = [];
  const general: string[] = [];
  for (const rec of blueprint.recommendations) {
    if (rec.match) {
      if (rec.match.test(evidence)) matched.push(rec.message);
    } else {
      general.push(rec.message);
    }
  }
  return matched.length > 0 ? [...matched, ...general] : general;
}
