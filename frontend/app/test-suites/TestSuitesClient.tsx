"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type AgentName = "C-API" | "C-UI";
type TargetEnvironment = "local" | "production";

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

type RunnableTestCase = {
  id: string;
  runnableId: string;
  agent: AgentName;
  label: string;
  priority: string;
  fileName: string;
  details?: JsonValue;
};

function builtInDetails(testCase: {
  id: string;
  label: string;
  agent: AgentName;
  priority: string;
}): JsonValue {
  return {
    id: testCase.id,
    label: testCase.label,
    agent: testCase.agent,
    priority: testCase.priority,
    automation: "Built-in deterministic check",
    note: "Source code lives in app/api/agents/run/route.ts.",
  };
}

const RUNNABLE_TEST_CASES: RunnableTestCase[] = [
  {
    id: "api-csrf-cors",
    runnableId: "api-csrf-cors",
    agent: "C-API",
    label: "API CSRF and CORS headers",
    priority: "High",
    fileName: "01-api-csrf-cors.json",
  },
  {
    id: "api-invalid-login",
    runnableId: "api-invalid-login",
    agent: "C-API",
    label: "API invalid login error",
    priority: "High",
    fileName: "02-api-invalid-login.json",
  },
  {
    id: "api-register-valid-user",
    runnableId: "api-register-valid-user",
    agent: "C-API",
    label: "API valid registration",
    priority: "High",
    fileName: "03-api-register-valid-user.json",
  },
  {
    id: "api-me-current-user",
    runnableId: "api-me-current-user",
    agent: "C-API",
    label: "API current user after registration",
    priority: "Medium",
    fileName: "04-api-me-current-user.json",
  },
  {
    id: "api-attempts-scoped",
    runnableId: "api-attempts-scoped",
    agent: "C-API",
    label: "API login attempts scoped to user",
    priority: "Medium",
    fileName: "05-api-attempts-scoped.json",
  },
  {
    id: "api-duplicate-username",
    runnableId: "api-duplicate-username",
    agent: "C-API",
    label: "API duplicate username handling",
    priority: "High",
    fileName: "06-api-duplicate-username.json",
  },
  {
    id: "api-logout-with-csrf",
    runnableId: "api-logout-with-csrf",
    agent: "C-API",
    label: "API logout with CSRF",
    priority: "Medium",
    fileName: "07-api-logout-with-csrf.json",
  },
  {
    id: "api-attempts-isolated",
    runnableId: "api-attempts-isolated",
    agent: "C-API",
    label: "API attempts isolated by user",
    priority: "Medium",
    fileName: "08-api-attempts-isolated.json",
  },
  {
    id: "ui-page-sign-in",
    runnableId: "ui-page-sign-in",
    agent: "C-UI",
    label: "UI sign-in page renders",
    priority: "Medium",
    fileName: "01-ui-page-sign-in.json",
  },
  {
    id: "ui-page-register",
    runnableId: "ui-page-register",
    agent: "C-UI",
    label: "UI register page renders",
    priority: "Medium",
    fileName: "02-ui-page-register.json",
  },
  {
    id: "ui-page-testing-reports",
    runnableId: "ui-page-testing-reports",
    agent: "C-UI",
    label: "UI Testing reports renders",
    priority: "Low",
    fileName: "03-ui-page-testing-reports.json",
  },
  {
    id: "ui-page-test-plans",
    runnableId: "ui-page-test-plans",
    agent: "C-UI",
    label: "UI Create Test Plans page renders",
    priority: "Low",
    fileName: "05-ui-page-test-plans.json",
  },
  {
    id: "ui-page-charts",
    runnableId: "ui-page-charts",
    agent: "C-UI",
    label: "UI Charts page renders",
    priority: "Medium",
    fileName: "04-ui-page-charts.json",
  },
  {
    id: "api-charts-public",
    runnableId: "api-charts-public",
    agent: "C-UI",
    label: "API public charts list",
    priority: "Medium",
    fileName: "11-api-charts-public.json",
  },
  {
    id: "api-charts-community",
    runnableId: "api-charts-community",
    agent: "C-UI",
    label: "API community charts aggregate",
    priority: "Medium",
    fileName: "12-api-charts-community.json",
  },
  {
    id: "api-charts-requires-auth",
    runnableId: "api-charts-requires-auth",
    agent: "C-UI",
    label: "API charts list requires auth",
    priority: "High",
    fileName: "13-api-charts-requires-auth.json",
  },
  {
    id: "api-charts-create",
    runnableId: "api-charts-create",
    agent: "C-UI",
    label: "API create chart when signed in",
    priority: "High",
    fileName: "14-api-charts-create.json",
  },
  {
    id: "ui-invalid-login-error",
    runnableId: "ui-invalid-login-error",
    agent: "C-UI",
    label: "UI invalid login backend error",
    priority: "High",
    fileName: "06-ui-invalid-login-error.json",
  },
  {
    id: "ui-register-user",
    runnableId: "ui-register-user",
    agent: "C-UI",
    label: "UI registration backend flow",
    priority: "High",
    fileName: "07-ui-register-user.json",
  },
  {
    id: "ui-duplicate-username-error",
    runnableId: "ui-duplicate-username-error",
    agent: "C-UI",
    label: "UI duplicate username backend error",
    priority: "High",
    fileName: "08-ui-duplicate-username-error.json",
  },
  {
    id: "ui-attempts-data",
    runnableId: "ui-attempts-data",
    agent: "C-UI",
    label: "UI attempts data available",
    priority: "Medium",
    fileName: "09-ui-attempts-data.json",
  },
  {
    id: "ui-logout-flow",
    runnableId: "ui-logout-flow",
    agent: "C-UI",
    label: "UI logout backend flow",
    priority: "Medium",
    fileName: "10-ui-logout-flow.json",
  },
];

const TEST_RUNS_STORAGE_KEY = "django-login-app:test-runs";

type TestSetTree = {
  fileName: string;
  folderName: string;
  sourcePlans: string[];
  cases: Array<{
    id: string;
    runnableId: string;
    fileName: string;
    label: string;
    agent: string;
    priority: string;
    details?: JsonValue;
  }>;
};

type SavedTestRun = {
  id: string;
  createdAt: string;
  name: string;
  target: TargetEnvironment;
  cases: TestSetTree["cases"];
};

function withBuiltInDetails(testCases: RunnableTestCase[]) {
  return testCases.map((testCase) => ({
    ...testCase,
    details: builtInDetails(testCase),
  }));
}

const BUILT_IN_TEST_SET_TREE: TestSetTree[] = [
  {
    fileName: "BuiltIn-API.json",
    folderName: "BuiltIn-API",
    sourcePlans: ["Hard-coded API test cases"],
    cases: withBuiltInDetails(
      RUNNABLE_TEST_CASES.filter((testCase) => testCase.agent === "C-API"),
    ),
  },
  {
    fileName: "BuiltIn-UI.json",
    folderName: "BuiltIn-UI",
    sourcePlans: ["Hard-coded UI test cases"],
    cases: withBuiltInDetails(
      RUNNABLE_TEST_CASES.filter((testCase) => testCase.agent === "C-UI"),
    ),
  },
];

export default function TestSuitesClient({ testSetTree }: { testSetTree: TestSetTree[] }) {
  const router = useRouter();
  const [visibleTarget, setVisibleTarget] = useState<TargetEnvironment | null>(null);
  const [selectedRunnableTestCases, setSelectedRunnableTestCases] = useState<
    Record<TargetEnvironment, string[]>
  >({
    local: [],
    production: [],
  });
  const [previewedCaseId, setPreviewedCaseId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  function togglePreview(caseId: string) {
    setPreviewedCaseId((current) => (current === caseId ? null : caseId));
  }

  useEffect(() => {
    const hostname = window.location.hostname;
    setVisibleTarget(
      hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
        ? "local"
        : "production",
    );
  }, []);

  useEffect(() => {
    function handleConversionCompleted() {
      router.refresh();
    }
    window.addEventListener("test-set-conversion-completed", handleConversionCompleted);
    return () =>
      window.removeEventListener("test-set-conversion-completed", handleConversionCompleted);
  }, [router]);

  function toggleRunnableTestCase(target: TargetEnvironment, testCaseId: string) {
    setSelectedRunnableTestCases((current) =>
      current[target].includes(testCaseId)
        ? {
            ...current,
            [target]: current[target].filter((selectedId) => selectedId !== testCaseId),
          }
        : {
            ...current,
            [target]: [...current[target], testCaseId],
          },
    );
  }

  function addSelectedToTestRun(target: TargetEnvironment, availableCases: TestSetTree["cases"]) {
    const selected = selectedRunnableTestCases[target];
    const cases = availableCases.filter((testCase) => selected.includes(testCase.id));
    if (cases.length === 0) {
      setMessage("Select at least one test case.");
      return;
    }
    const runnableCases = cases.filter((testCase) => testCase.runnableId);
    if (runnableCases.length === 0) {
      setMessage("Select at least one automated test case.");
      return;
    }
    const name = window.prompt("Name this test run:");
    if (!name?.trim()) {
      setMessage("Test run was not created. Enter a name to create one.");
      return;
    }

    const testRun: SavedTestRun = {
      id: `TestRun-${Date.now()}`,
      createdAt: new Date().toISOString(),
      name: name.trim(),
      target,
      cases: runnableCases,
    };
    let savedTestRuns: SavedTestRun[] = [];
    try {
      const rawTestRuns = window.localStorage.getItem(TEST_RUNS_STORAGE_KEY);
      savedTestRuns = rawTestRuns ? (JSON.parse(rawTestRuns) as SavedTestRun[]) : [];
      if (!Array.isArray(savedTestRuns)) {
        savedTestRuns = [];
      }
    } catch {
      savedTestRuns = [];
    }
    window.localStorage.setItem(TEST_RUNS_STORAGE_KEY, JSON.stringify([testRun, ...savedTestRuns]));
    setMessage(`Created test run "${name.trim()}" with ${runnableCases.length} automated test case${runnableCases.length === 1 ? "" : "s"}.`);
    router.push("/test-runs");
  }

  function renderTestingCard(target: TargetEnvironment) {
    const selected = selectedRunnableTestCases[target];
    const visibleTestSets =
      target === "local" ? [...BUILT_IN_TEST_SET_TREE, ...testSetTree] : BUILT_IN_TEST_SET_TREE;
    const visibleCases = visibleTestSets.flatMap((testSet) => testSet.cases);
    const apiTestSets = visibleTestSets.filter((testSet) =>
      testSet.cases.some((testCase) => testCase.agent === "C-API"),
    );
    const uiTestSets = visibleTestSets.filter((testSet) =>
      testSet.cases.some((testCase) => testCase.agent === "C-UI"),
    );

    function renderTestSet(testSet: TestSetTree) {
      return (
        <li className="test-set-tree-item" key={testSet.fileName}>
          <details>
            <summary>
              <span>{testSet.folderName}</span>
              <small>
                {testSet.cases.length} test case
                {testSet.cases.length === 1 ? "" : "s"}
              </small>
            </summary>
            <div className="test-set-tree-meta">
              <span>{testSet.fileName}</span>
              {testSet.sourcePlans.length > 0 ? (
                <span>Source: {testSet.sourcePlans.join(", ")}</span>
              ) : null}
            </div>
            {testSet.cases.length > 0 ? (
              <ul className="test-set-case-list">
                {testSet.cases.map((testCase) => {
                  const isPreviewing = previewedCaseId === testCase.id;
                  return (
                    <li className="test-set-case-item" key={testCase.fileName}>
                      <div className="test-set-case-row">
                        <label className="testing-agent-toggle test-set-case-toggle">
                          <input
                            type="checkbox"
                            checked={selected.includes(testCase.id)}
                            onChange={() => toggleRunnableTestCase(target, testCase.id)}
                            disabled={!testCase.runnableId}
                          />
                          <span>{testCase.label}</span>
                        </label>
                        <button
                          type="button"
                          className="test-set-case-preview-toggle"
                          aria-expanded={isPreviewing}
                          onClick={() => togglePreview(testCase.id)}
                        >
                          {isPreviewing ? "Hide preview" : "Preview"}
                        </button>
                      </div>
                      <small>
                        {testCase.agent} | {testCase.priority} | {testCase.fileName}
                        {testCase.runnableId ? "" : " | not automated"}
                      </small>
                      {isPreviewing ? (
                        <pre className="test-set-case-preview" aria-live="polite">
                          {JSON.stringify(testCase.details ?? {}, null, 2)}
                        </pre>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="test-set-tree-empty">
                No separate test case files saved for this test set yet.
              </p>
            )}
          </details>
        </li>
      );
    }

    function renderSuite(title: string, testSets: TestSetTree[]) {
      return (
        <section className="test-suite-group" aria-labelledby={`${target}-${title}`}>
          <h4 id={`${target}-${title}`}>{title}</h4>
          {testSets.length > 0 ? (
            <ul className="test-set-tree-list">{testSets.map(renderTestSet)}</ul>
          ) : (
            <p className="test-set-tree-empty">No test sets found for this suite.</p>
          )}
        </section>
      );
    }

    return (
      <section className="card testing-card" aria-labelledby={`testing-${target}-title`}>
        <h2 id={`testing-${target}-title`}>Test Suites</h2>

        <section className="test-set-tree" aria-label="Test suites">
          {renderSuite("API Suite", apiTestSets)}
          {renderSuite("UI Suite", uiTestSets)}
        </section>
        <button
          className="btn-primary testing-run-button"
          type="button"
          onClick={() => addSelectedToTestRun(target, visibleCases)}
          disabled={selected.length === 0}
        >
          Create New Test Run
        </button>
        {message ? (
          <p className="agent-run-status" aria-live="polite">
            {message}
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <div className="centered-page">
      <main className="home-stack">
        {visibleTarget ? renderTestingCard(visibleTarget) : null}

      </main>
    </div>
  );
}
