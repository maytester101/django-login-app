import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { logEvent } from "../../../../lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_AGENTS = new Set(["C-API", "C-UI", "mixed"]);
const ALLOWED_TARGETS = new Set(["local", "production"]);
const TEST_CASES_BY_AGENT: Record<string, string[]> = {
  "C-API": [
    "api-removed-report-endpoint",
    "api-me-requires-auth",
    "api-attempts-requires-auth",
    "api-csrf-cors",
    "api-login-cors-preflight",
    "api-invalid-login",
    "api-register-valid-user",
    "api-me-current-user",
    "api-attempts-scoped",
    "api-duplicate-username",
    "api-logout-requires-csrf",
    "api-logout-with-csrf",
    "api-login-after-logout",
    "api-second-user-register",
    "api-attempts-isolated",
  ],
  "C-UI": [
    "ui-page-sign-in",
    "ui-page-register",
    "ui-page-testing-reports",
    "ui-page-test-plans",
    "ui-invalid-login-error",
    "ui-register-user",
    "ui-duplicate-username-error",
    "ui-attempts-data",
    "ui-logout-flow",
    "ui-page-charts",
    "api-charts-public",
    "api-charts-community",
    "api-charts-requires-auth",
    "api-charts-create",
  ],
};
const DEFAULT_AGENT_CONFIGS: Record<string, AgentConfig> = {
  "C-API": {
    name: "C-API",
    model: "qwen2.5:14b",
    role: "api-tester",
  },
  "C-UI": {
    name: "C-UI",
    model: "gpt-oss:20b",
    role: "ui-tester",
  },
  mixed: {
    name: "mixed",
    model: "mixed",
    role: "test-runner",
  },
};

type AgentConfig = {
  name: string;
  model: string;
  role: string;
  targets?: Record<string, unknown>;
  scope?: string[];
};

type TestResult = {
  id: string;
  name: string;
  passed: boolean;
  evidence: string;
};

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

type ResponseData = {
  status: number;
  headers: Headers;
  text: string;
  json: JsonValue;
};

type TargetEnvironment = "local" | "production";

type RunnerTargets = {
  apiBase: string;
  webBase: string;
  webOrigin: string;
};

type SavedReport = {
  fileName: string;
  relativePath: string;
};

type StoredReport = {
  id: number;
};

type GeneratedRunnableCase = {
  id: string;
  label: string;
  agent: string;
  runnerType: string;
  method: string;
  path: string;
  body: Record<string, unknown> | null;
  expectedStatus: number | null;
  expectedText: string;
};

class TestSession {
  private cookies = new Map<string, string>();
  csrfToken = "";

  constructor(
    private readonly baseUrl: string,
    private readonly origin: string,
  ) {}

  async request(
    method: string,
    path: string,
    body?: Record<string, unknown>,
    options: { csrf?: boolean; extraHeaders?: Record<string, string> } = {},
  ): Promise<ResponseData> {
    const upperMethod = method.toUpperCase();
    const methodAllowsBody = upperMethod !== "GET" && upperMethod !== "HEAD";
    const hasBody =
      methodAllowsBody && body !== undefined && body !== null && Object.keys(body).length > 0;

    const headers = new Headers({
      Accept: "application/json",
      Origin: this.origin,
      ...options.extraHeaders,
    });
    if (hasBody) {
      headers.set("Content-Type", "application/json");
    }
    if (options.csrf && this.csrfToken) {
      headers.set("X-CSRFToken", this.csrfToken);
    }
    const cookie = this.cookieHeader();
    if (cookie) {
      headers.set("Cookie", cookie);
    }

    const response = await fetch(`${this.baseUrl}${path}`, {
      method: upperMethod,
      headers,
      body: hasBody ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "manual",
    });

    this.storeCookies(response.headers);
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text,
      json: parseJson(text),
    };
  }

  async refreshCsrf(): Promise<ResponseData> {
    const response = await this.request("GET", "/api/csrf/");
    if (isObject(response.json) && typeof response.json.csrfToken === "string") {
      this.csrfToken = response.json.csrfToken;
    }
    return response;
  }

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
  }

  private storeCookies(headers: Headers): void {
    const rawCookies =
      typeof headers.getSetCookie === "function"
        ? headers.getSetCookie()
        : headers.get("set-cookie")
          ? [headers.get("set-cookie") as string]
          : [];
    for (const rawCookie of rawCookies) {
      const [pair] = rawCookie.split(";");
      const index = pair.indexOf("=");
      if (index > 0) {
        this.cookies.set(pair.slice(0, index), pair.slice(index + 1));
      }
    }
  }
}

function isLocalRequest(request: NextRequest): boolean {
  if (process.env.VERCEL) {
    return false;
  }
  const host = request.headers.get("host") || "";
  return (
    host.startsWith("localhost:") ||
    host.startsWith("127.0.0.1:") ||
    host.startsWith("[::1]:")
  );
}

function trimOutput(value: string): string {
  return value.length > 6000 ? `${value.slice(0, 6000)}\n\n[output truncated]` : value;
}

function formatTimestampForFile(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("-");
}

function sanitizeFilePart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function buildReportFileName(testRunName: string, createdAt: Date): string {
  const testRunSlug = sanitizeFilePart(testRunName);
  return [
    "TestRunReport",
    ...(testRunSlug ? [testRunSlug] : []),
    formatTimestampForFile(createdAt),
  ].join("-");
}

async function saveAgentRunReport(
  repoRoot: string,
  agent: string,
  target: TargetEnvironment,
  output: string,
  testRunName = "",
  fileName?: string,
  createdAt: Date = new Date(),
): Promise<SavedReport> {
  const reportsDir = resolve(repoRoot, "testRunReports");
  const resolvedFileName = fileName || buildReportFileName(testRunName, createdAt);
  const reportPath = resolve(reportsDir, resolvedFileName);
  const report = [
    `Agent: ${agent}`,
    `Environment: ${target}`,
    ...(testRunName ? [`Test run: ${testRunName}`] : []),
    `Created: ${createdAt.toISOString()}`,
    "",
    output,
    "",
  ].join("\n");

  await mkdir(reportsDir, { recursive: true });
  await writeFile(reportPath, report, "utf8");
  return {
    fileName: resolvedFileName,
    relativePath: relative(repoRoot, reportPath),
  };
}

function logRunResults(
  agent: string,
  target: TargetEnvironment,
  runId: string,
  output: string,
): { passCount: number; failCount: number } {
  let passCount = 0;
  let failCount = 0;
  for (const line of output.split("\n")) {
    const match = line.match(
      /^(PASS|FAIL) \| (?:\[([^\]]+)\] \| )?([^|]+) \| (.*)$/,
    );
    if (!match) continue;
    const [, status, rawId, rawName, rawEvidence] = match;
    const passed = status === "PASS";
    if (passed) passCount += 1;
    else failCount += 1;
    void logEvent({
      event: passed ? "test_case_pass" : "test_case_fail",
      level: passed ? "info" : "warn",
      runId,
      agent,
      target,
      testCase: rawName.trim(),
      testCaseId: rawId || undefined,
      status,
      detail: rawEvidence.trim(),
    });
  }
  return { passCount, failCount };
}

async function loadAgentConfig(repoRoot: string, agent: string): Promise<AgentConfig> {
  const agentBasePath = resolve(repoRoot, "qa", "agents", agent);
  try {
    const configText = await readFile(`${agentBasePath}.json`, "utf8");
    return JSON.parse(configText) as AgentConfig;
  } catch {
    return DEFAULT_AGENT_CONFIGS[agent];
  }
}

function parseJson(text: string): JsonValue {
  if (!text) return null;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return null;
  }
}

function testStatusFromOutput(output: string): "PASS" | "FAIL" {
  return output.includes("Result: FAIL") || !output.includes("Result: PASS") ? "FAIL" : "PASS";
}

async function saveProductionRunReport(
  apiBase: string,
  config: AgentConfig,
  target: TargetEnvironment,
  output: string,
  status: "PASS" | "FAIL" | "ERROR",
): Promise<StoredReport> {
  const response = await fetch(`${apiBase}/api/test-run-reports/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      agent: config.name,
      environment: target,
      model: config.model,
      status,
      output,
    }),
    cache: "no-store",
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Could not save production report (${response.status}): ${text}`);
  }
  return parseJson(text) as StoredReport;
}

function isObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readString(value: JsonValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function readNumber(value: JsonValue | undefined): number | null {
  return typeof value === "number" ? value : null;
}

function inferGeneratedPagePath(testCase: { id: string; label: string; expected: string }): string {
  const text = `${testCase.id} ${testCase.label} ${testCase.expected}`.toLowerCase();
  if (text.includes("register") || text.includes("registration")) return "/register";
  if (text.includes("report")) return "/testing-reports";
  if (text.includes("plan")) return "/test-plans";
  if (text.includes("suite")) return "/test-suites";
  if (text.includes("run")) return "/test-runs";
  if (text.includes("chart")) return "/charts";
  if (text.includes("sign") || text.includes("login")) return "/";
  return "";
}

function inferExpectedText(path: string, fallback: string): string {
  if (path === "/") return "Sign in";
  if (path === "/register") return "Create account";
  if (path === "/charts") return "Charts";
  if (path === "/testing-reports") return "Testing reports";
  if (path === "/test-plans") return "Create Test Plans";
  if (path === "/test-suites") return "Test Suites";
  if (path === "/test-runs") return "Test Runs";
  return fallback;
}

function normalizeGeneratedCase(rawCase: JsonValue): GeneratedRunnableCase | null {
  if (!isObject(rawCase)) {
    return null;
  }
  const expected = readString(rawCase.expected);
  const id = readString(rawCase.id);
  const label = readString(rawCase.label) || id;
  const runnerType = readString(rawCase.runnerType).toLowerCase();
  const inferredPath = inferGeneratedPagePath({ id, label, expected });
  const path = readString(rawCase.path) || inferredPath;
  const body = isObject(rawCase.body) ? rawCase.body : null;

  return {
    id,
    label,
    agent: readString(rawCase.agent),
    runnerType: runnerType || (path.startsWith("/api/") ? "api" : "page"),
    method: readString(rawCase.method).toUpperCase() || "GET",
    path,
    body,
    expectedStatus: readNumber(rawCase.expectedStatus),
    expectedText: readString(rawCase.expectedText) || inferExpectedText(path, expected),
  };
}

function record(
  results: TestResult[],
  id: string,
  name: string,
  passed: boolean,
  evidence: string,
): void {
  results.push({ id, name, passed, evidence });
}

function recordSelected(
  results: TestResult[],
  selectedTestCases: Set<string> | null,
  id: string,
  name: string,
  passed: boolean,
  evidence: string,
): void {
  if (!selectedTestCases || selectedTestCases.has(id)) {
    record(results, id, name, passed, evidence);
  }
}

function formatResults(
  agent: string,
  config: AgentConfig,
  targets: string[],
  results: TestResult[],
): string {
  const failed = results.filter((result) => !result.passed);
  const lines = [
    `${agent} test run`,
    `Model: ${config.model}`,
    ...targets,
    `Result: ${failed.length === 0 ? "PASS" : "FAIL"}`,
    "",
    ...results.map((result) => {
      const status = result.passed ? "PASS" : "FAIL";
      const idTag = result.id ? `[${result.id}] | ` : "";
      return `${status} | ${idTag}${result.name} | ${result.evidence}`;
    }),
  ];
  return trimOutput(lines.join("\n"));
}

function getLocalWebOrigin(request: NextRequest): string {
  const host = request.headers.get("host") || "";
  if (
    host.startsWith("localhost:") ||
    host.startsWith("127.0.0.1:") ||
    host.startsWith("[::1]:")
  ) {
    return `http://${host}`;
  }
  return request.nextUrl.origin.replace("0.0.0.0", "127.0.0.1");
}

function getTargets(target: TargetEnvironment, request: NextRequest): RunnerTargets {
  if (target === "production") {
    return {
      apiBase: "https://django-login-api.vercel.app",
      webBase: "https://django-login-web.vercel.app",
      webOrigin: "https://django-login-web.vercel.app",
    };
  }
  const webOrigin = getLocalWebOrigin(request);
  return {
    apiBase: "http://127.0.0.1:8000",
    webBase: webOrigin,
    webOrigin,
  };
}

async function runApiTests(
  config: AgentConfig,
  targets: RunnerTargets,
  target: TargetEnvironment,
  selectedTestCases: Set<string> | null,
): Promise<string> {
  const username = `qa-c-${Date.now()}`;
  const secondUsername = `${username}-b`;
  const password = "Api-pass-12345";
  const secondPassword = "Api-pass-67890";
  const results: TestResult[] = [];
  const session = new TestSession(targets.apiBase, targets.webOrigin);

  let response = await session.request("GET", "/api/agent-bug-report/");
  recordSelected(
    results,
    selectedTestCases,
    "api-removed-report-endpoint",
    "removed agent report endpoint returns 404",
    response.status === 404 && isObject(response.json),
    `status=${response.status}`,
  );

  response = await session.request("GET", "/api/me/");
  recordSelected(
    results,
    selectedTestCases,
    "api-me-requires-auth",
    "unauthenticated /api/me/ is rejected",
    response.status === 401 || response.status === 403,
    `status=${response.status}`,
  );

  response = await session.request("GET", "/api/attempts/");
  recordSelected(
    results,
    selectedTestCases,
    "api-attempts-requires-auth",
    "unauthenticated /api/attempts/ is rejected",
    response.status === 401 || response.status === 403,
    `status=${response.status}`,
  );

  response = await session.refreshCsrf();
  recordSelected(
    results,
    selectedTestCases,
    "api-csrf-cors",
    "/api/csrf/ returns token and CORS headers",
    response.status === 200 &&
      Boolean(session.csrfToken) &&
      response.headers.get("access-control-allow-origin") === targets.webOrigin &&
      response.headers.get("access-control-allow-credentials") === "true",
    `status=${response.status} origin=${response.headers.get("access-control-allow-origin")}`,
  );

  response = await session.request(
    "OPTIONS",
    "/api/login/",
    undefined,
    {
      extraHeaders: {
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-csrftoken",
      },
    },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-login-cors-preflight",
    "CORS preflight /api/login/ succeeds",
    response.status === 200,
    `status=${response.status}`,
  );

  response = await session.request(
    "POST",
    "/api/login/",
    { username: "qa-c-no-such-user", password: "bad" },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-invalid-login",
    "invalid login is rejected with JSON detail",
    response.status === 400 && isObject(response.json) && typeof response.json.detail === "string",
    `status=${response.status} body=${response.text}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/register/",
    { username, password },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-register-valid-user",
    "valid registration creates user",
    response.status === 201 && isObject(response.json) && response.json.username === username,
    `status=${response.status} user=${username}`,
  );

  response = await session.request("GET", "/api/me/");
  recordSelected(
    results,
    selectedTestCases,
    "api-me-current-user",
    "/api/me/ returns current user",
    response.status === 200 && isObject(response.json) && response.json.username === username,
    `status=${response.status}`,
  );

  response = await session.request("GET", "/api/attempts/");
  recordSelected(
    results,
    selectedTestCases,
    "api-attempts-scoped",
    "/api/attempts/ returns scoped attempts",
    response.status === 200 &&
      Array.isArray(response.json) &&
      response.json.length >= 1 &&
      response.json.every((row) => isObject(row) && row.username === username),
    `status=${response.status} count=${Array.isArray(response.json) ? response.json.length : 0}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/register/",
    { username, password },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-duplicate-username",
    "duplicate username is rejected",
    response.status === 400 && response.text.includes("That username is already taken."),
    `status=${response.status} body=${response.text}`,
  );

  response = await session.request("POST", "/api/logout/", {});
  recordSelected(
    results,
    selectedTestCases,
    "api-logout-requires-csrf",
    "logout without CSRF is rejected",
    response.status === 403,
    `status=${response.status} body=${response.text}`,
  );

  await session.refreshCsrf();
  response = await session.request("POST", "/api/logout/", {}, { csrf: true });
  recordSelected(
    results,
    selectedTestCases,
    "api-logout-with-csrf",
    "logout with CSRF succeeds",
    response.status === 204,
    `status=${response.status}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/login/",
    { username, password },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-login-after-logout",
    "valid login succeeds after logout",
    response.status === 200 && isObject(response.json) && response.json.username === username,
    `status=${response.status}`,
  );

  const secondSession = new TestSession(targets.apiBase, targets.webOrigin);
  await secondSession.refreshCsrf();
  response = await secondSession.request(
    "POST",
    "/api/register/",
    { username: secondUsername, password: secondPassword },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-second-user-register",
    "second user registration succeeds",
    response.status === 201,
    `status=${response.status}`,
  );
  response = await secondSession.request("GET", "/api/attempts/");
  recordSelected(
    results,
    selectedTestCases,
    "api-attempts-isolated",
    "attempts are isolated by user",
    response.status === 200 &&
      Array.isArray(response.json) &&
      response.json.every((row) => isObject(row) && row.username === secondUsername),
    `status=${response.status} count=${Array.isArray(response.json) ? response.json.length : 0}`,
  );

  return formatResults(
    "C-API",
    config,
    [
      `Target: ${target}`,
      `API target: ${targets.apiBase}`,
      `Web origin: ${targets.webOrigin}`,
    ],
    results,
  );
}

async function fetchText(url: string): Promise<{ status: number; text: string }> {
  const response = await fetch(url, { cache: "no-store" });
  return { status: response.status, text: await response.text() };
}

async function runUiTests(
  config: AgentConfig,
  targets: RunnerTargets,
  target: TargetEnvironment,
  selectedTestCases: Set<string> | null,
): Promise<string> {
  const results: TestResult[] = [];

  for (const [id, path, expectedText] of [
    ["ui-page-sign-in", "/", "Sign in"],
    ["ui-page-register", "/register", "Create account"],
    ["ui-page-test-suites", "/test-suites", "Test Suites"],
    ["ui-page-testing-reports", "/testing-reports", "Testing reports"],
    ["ui-page-test-plans", "/test-plans", "Create Test Plans"],
    ["ui-page-charts", "/charts", "Charts"],
  ] as const) {
    const response = await fetchText(`${targets.webBase}${path}`);
    recordSelected(
      results,
      selectedTestCases,
      id,
      `${path} renders expected content`,
      response.status === 200 && response.text.includes(expectedText),
      `status=${response.status} expected=${expectedText}`,
    );
  }

  const session = new TestSession(targets.apiBase, targets.webOrigin);
  const anonymousSession = new TestSession(targets.apiBase, targets.webOrigin);
  const username = `qa-c-ui-${Date.now()}`;
  const password = "Ui-pass-12345";

  let response = await anonymousSession.request("GET", "/api/charts/");
  recordSelected(
    results,
    selectedTestCases,
    "api-charts-requires-auth",
    "authenticated charts list requires session",
    response.status === 401 || response.status === 403,
    `status=${response.status}`,
  );

  response = await anonymousSession.request("GET", "/api/charts/public/");
  recordSelected(
    results,
    selectedTestCases,
    "api-charts-public",
    "public charts list is available without auth",
    response.status === 200 && Array.isArray(response.json),
    `status=${response.status}`,
  );

  response = await anonymousSession.request("GET", "/api/charts/community/");
  recordSelected(
    results,
    selectedTestCases,
    "api-charts-community",
    "community charts aggregate is available without auth",
    response.status === 200 && Array.isArray(response.json),
    `status=${response.status}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/login/",
    { username: "qa-c-ui-no-such-user", password: "bad" },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "ui-invalid-login-error",
    "invalid login backend returns UI error message",
    response.status === 400 && response.text.includes("Invalid username or password."),
    `status=${response.status} body=${response.text}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/register/",
    { username, password },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "ui-register-user",
    "registration flow backend creates throwaway user",
    response.status === 201,
    `status=${response.status} user=${username}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/register/",
    { username, password: "Other-pass-12345" },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "ui-duplicate-username-error",
    "duplicate username backend returns UI error message",
    response.status === 400 && response.text.includes("That username is already taken."),
    `status=${response.status} body=${response.text}`,
  );

  response = await session.request("GET", "/api/attempts/");
  recordSelected(
    results,
    selectedTestCases,
    "ui-attempts-data",
    "attempts data available for UI table",
    response.status === 200 && Array.isArray(response.json) && response.json.length >= 1,
    `status=${response.status} count=${Array.isArray(response.json) ? response.json.length : 0}`,
  );

  await session.refreshCsrf();
  response = await session.request(
    "POST",
    "/api/charts/",
    {
      title: `QA chart ${username}`,
      kind: "bar",
      grouping: "by-outcome",
      isPublic: true,
    },
    { csrf: true },
  );
  recordSelected(
    results,
    selectedTestCases,
    "api-charts-create",
    "authenticated user can create a chart",
    response.status === 201 && isObject(response.json) && Boolean(readString(response.json.title)),
    `status=${response.status}`,
  );

  await session.refreshCsrf();
  response = await session.request("POST", "/api/logout/", {}, { csrf: true });
  recordSelected(
    results,
    selectedTestCases,
    "ui-logout-flow",
    "logout flow backend succeeds",
    response.status === 204,
    `status=${response.status}`,
  );

  return formatResults(
    "C-UI",
    config,
    [
      `Target: ${target}`,
      `Web target: ${targets.webBase}`,
      `API target: ${targets.apiBase}`,
    ],
    results,
  );
}

async function loadGeneratedTestCase(
  repoRoot: string,
  generatedId: string,
): Promise<GeneratedRunnableCase | null> {
  const match = generatedId.match(/^generated:([^:]+):(.+)$/);
  if (!match) {
    return null;
  }
  const [, folderName, caseId] = match;
  const folderPath = resolve(repoRoot, "testSets", folderName);

  try {
    const entries = await readdir(folderPath);
    for (const entry of entries.filter((fileName) => fileName.endsWith(".json"))) {
      const content = await readFile(resolve(folderPath, entry), "utf8");
      const parsed = parseJson(content);
      if (!isObject(parsed) || !isObject(parsed.case)) {
        continue;
      }
      const rawCaseId = readString(parsed.case.id) || entry;
      if (rawCaseId === caseId) {
        return normalizeGeneratedCase(parsed.case);
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function runGeneratedTests(
  repoRoot: string,
  targets: RunnerTargets,
  generatedIds: string[],
): Promise<string> {
  const results: TestResult[] = [];
  const session = new TestSession(targets.apiBase, targets.webOrigin);

  for (const generatedId of generatedIds) {
    const testCase = await loadGeneratedTestCase(repoRoot, generatedId);
    if (!testCase) {
      record(results, generatedId, generatedId, false, "generated case file was not found");
      continue;
    }

    if (testCase.runnerType === "api") {
      if (!testCase.path || testCase.expectedStatus === null) {
        record(results, generatedId, testCase.label, false, "missing api runner fields");
        continue;
      }
      if (testCase.method !== "GET") {
        await session.refreshCsrf();
      }
      const response = await session.request(
        testCase.method || "GET",
        testCase.path,
        testCase.body || undefined,
        { csrf: testCase.method !== "GET" },
      );
      const expectedTextMatches =
        !testCase.expectedText || response.text.includes(testCase.expectedText);
      record(
        results,
        generatedId,
        testCase.label,
        response.status === testCase.expectedStatus && expectedTextMatches,
        `status=${response.status} expected=${testCase.expectedStatus}`,
      );
      continue;
    }

    if (testCase.runnerType === "page") {
      if (!testCase.path || !testCase.expectedText) {
        record(results, generatedId, testCase.label, false, "missing page runner fields");
        continue;
      }
      const response = await fetchText(`${targets.webBase}${testCase.path}`);
      record(
        results,
        generatedId,
        testCase.label,
        response.status === 200 && response.text.includes(testCase.expectedText),
        `status=${response.status} expected=${testCase.expectedText}`,
      );
      continue;
    }

    record(
      results,
      generatedId,
      testCase.label,
      false,
      `unsupported runnerType=${testCase.runnerType}`,
    );
  }

  return formatResults(
    "generated",
    { name: "generated", model: "generic", role: "generated-test-runner" },
    [`API target: ${targets.apiBase}`, `Web target: ${targets.webBase}`],
    results,
  );
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { agent?: string; target?: string; testCases?: string[]; testRunName?: string }
    | null;
  const agent = body?.agent;
  if (!agent || !ALLOWED_AGENTS.has(agent)) {
    return NextResponse.json({ detail: "Unknown testing agent." }, { status: 400 });
  }
  const target = body?.target;
  if (!target || !ALLOWED_TARGETS.has(target)) {
    return NextResponse.json({ detail: "Unknown testing target." }, { status: 400 });
  }

  const localRequest = isLocalRequest(request);
  if (!localRequest && target !== "production") {
    return NextResponse.json(
      {
        detail:
          "Local agent runs are local-only. Open the app from http://localhost:3002 to use them.",
      },
      { status: 403 },
    );
  }

  const repoRoot = resolve(process.cwd(), "..");
  const config = await loadAgentConfig(repoRoot, agent);
  const targetEnvironment = target as TargetEnvironment;
  const targets = getTargets(targetEnvironment, request);
  const testRunName = body?.testRunName || "";
  const runStartedAt = new Date();
  const runId = buildReportFileName(testRunName, runStartedAt);
  const requestedTestCases = Array.isArray(body?.testCases)
    ? body.testCases.filter((testCase): testCase is string => typeof testCase === "string")
    : [];
  const allowedTestCases =
    agent === "mixed" ? Object.values(TEST_CASES_BY_AGENT).flat() : TEST_CASES_BY_AGENT[agent] || [];
  const selectedTestCases =
    requestedTestCases.length > 0
      ? new Set(requestedTestCases.filter((testCase) => allowedTestCases.includes(testCase)))
      : null;
  if (agent !== "mixed" && requestedTestCases.length > 0 && selectedTestCases?.size === 0) {
    return NextResponse.json(
      { detail: "Select at least one runnable test case for this agent." },
      { status: 400 },
    );
  }

  void logEvent({
    event: "test_run_start",
    runId,
    agent,
    target: targetEnvironment,
    detail: `${requestedTestCases.length} requested cases`,
  });

  try {
    let output = "";
    if (agent === "mixed") {
      const apiTestCases = new Set(
        requestedTestCases.filter((testCase) => TEST_CASES_BY_AGENT["C-API"].includes(testCase)),
      );
      const uiTestCases = new Set(
        requestedTestCases.filter((testCase) => TEST_CASES_BY_AGENT["C-UI"].includes(testCase)),
      );
      const generatedTestCases = requestedTestCases.filter((testCase) =>
        testCase.startsWith("generated:"),
      );
      const skippedTestCases = requestedTestCases.filter(
        (testCase) => !allowedTestCases.includes(testCase) && !testCase.startsWith("generated:"),
      );
      const outputs = [
        `${body?.testRunName || "Test run"} combined report`,
        `Target: ${targetEnvironment}`,
      ];
      if (apiTestCases.size > 0) {
        outputs.push(
          await runApiTests(
            await loadAgentConfig(repoRoot, "C-API"),
            targets,
            targetEnvironment,
            apiTestCases,
          ),
        );
      }
      if (uiTestCases.size > 0) {
        outputs.push(
          await runUiTests(
            await loadAgentConfig(repoRoot, "C-UI"),
            targets,
            targetEnvironment,
            uiTestCases,
          ),
        );
      }
      if (generatedTestCases.length > 0) {
        outputs.push(await runGeneratedTests(repoRoot, targets, generatedTestCases));
      }
      if (skippedTestCases.length > 0) {
        outputs.push(
          [
            "Skipped non-runnable generated test cases:",
            ...skippedTestCases.map((testCase) => `SKIP | ${testCase}`),
          ].join("\n"),
        );
      }
      output = trimOutput(outputs.join("\n\n"));
    } else {
      output =
        agent === "C-API"
          ? await runApiTests(config, targets, targetEnvironment, selectedTestCases)
          : await runUiTests(config, targets, targetEnvironment, selectedTestCases);
    }
    const { passCount, failCount } = logRunResults(agent, targetEnvironment, runId, output);
    if (!localRequest) {
      const report = await saveProductionRunReport(
        targets.apiBase,
        config,
        targetEnvironment,
        output,
        testStatusFromOutput(output),
      );
      void logEvent({
        event: "test_run_completed",
        runId,
        agent,
        target: targetEnvironment,
        status: testStatusFromOutput(output),
        passCount,
        failCount,
        durationMs: Date.now() - runStartedAt.getTime(),
        detail: `production report id=${report.id}`,
      });
      return NextResponse.json({
        completed: true,
        reportId: report.id,
        reportUrl: "/testing-reports",
        detail: "Production test run completed and saved to Testing reports.",
      });
    }
    const report = await saveAgentRunReport(
      repoRoot,
      agent,
      targetEnvironment,
      output,
      testRunName,
      runId,
      runStartedAt,
    );
    void logEvent({
      event: "test_run_completed",
      runId,
      agent,
      target: targetEnvironment,
      status: testStatusFromOutput(output),
      passCount,
      failCount,
      durationMs: Date.now() - runStartedAt.getTime(),
      detail: `report ${report.fileName}`,
    });
    return NextResponse.json({
      reportFile: report.fileName,
      reportPath: report.relativePath,
      reportUrl: `/api/agents/reports?file=${encodeURIComponent(report.fileName)}`,
    });
  } catch (error) {
    const detail =
      error instanceof Error
        ? error.message
        : "Could not run the local testing agent.";
    void logEvent({
      event: "test_run_error",
      level: "error",
      runId,
      agent,
      target: targetEnvironment,
      detail,
      durationMs: Date.now() - runStartedAt.getTime(),
    });
    if (!localRequest) {
      try {
        const report = await saveProductionRunReport(
          targets.apiBase,
          config,
          targetEnvironment,
          `Result: ERROR\n\n${detail}`,
          "ERROR",
        );
        return NextResponse.json(
          {
            detail,
            reportId: report.id,
            reportUrl: "/testing-reports",
          },
          { status: 500 },
        );
      } catch {
        return NextResponse.json({ detail }, { status: 500 });
      }
    }
    try {
      const report = await saveAgentRunReport(
        repoRoot,
        agent,
        targetEnvironment,
        `Result: ERROR\n\n${detail}`,
        testRunName,
        runId,
        runStartedAt,
      );
      return NextResponse.json(
        {
          detail,
          reportFile: report.fileName,
          reportPath: report.relativePath,
          reportUrl: `/api/agents/reports?file=${encodeURIComponent(report.fileName)}`,
        },
        { status: 500 },
      );
    } catch {
      // If report writing also fails, return the original run error.
    }
    return NextResponse.json({ detail }, { status: 500 });
  }
}
