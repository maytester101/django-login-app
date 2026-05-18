"use client";

import { useEffect, useState } from "react";

type AgentName = "C-API" | "C-UI";
type TargetEnvironment = "local" | "production";

type RunnableTestCase = {
  id: string;
  agent: AgentName;
  label: string;
  priority: string;
  fileName: string;
};

const RUNNABLE_TEST_CASES: RunnableTestCase[] = [
  {
    id: "api-csrf-cors",
    agent: "C-API",
    label: "API CSRF and CORS headers",
    priority: "High",
    fileName: "01-api-csrf-cors.json",
  },
  {
    id: "api-invalid-login",
    agent: "C-API",
    label: "API invalid login error",
    priority: "High",
    fileName: "02-api-invalid-login.json",
  },
  {
    id: "api-register-valid-user",
    agent: "C-API",
    label: "API valid registration",
    priority: "High",
    fileName: "03-api-register-valid-user.json",
  },
  {
    id: "api-me-current-user",
    agent: "C-API",
    label: "API current user after registration",
    priority: "Medium",
    fileName: "04-api-me-current-user.json",
  },
  {
    id: "api-attempts-scoped",
    agent: "C-API",
    label: "API login attempts scoped to user",
    priority: "Medium",
    fileName: "05-api-attempts-scoped.json",
  },
  {
    id: "api-duplicate-username",
    agent: "C-API",
    label: "API duplicate username handling",
    priority: "High",
    fileName: "06-api-duplicate-username.json",
  },
  {
    id: "api-logout-with-csrf",
    agent: "C-API",
    label: "API logout with CSRF",
    priority: "Medium",
    fileName: "07-api-logout-with-csrf.json",
  },
  {
    id: "api-attempts-isolated",
    agent: "C-API",
    label: "API attempts isolated by user",
    priority: "Medium",
    fileName: "08-api-attempts-isolated.json",
  },
  {
    id: "ui-page-sign-in",
    agent: "C-UI",
    label: "UI sign-in page renders",
    priority: "Medium",
    fileName: "01-ui-page-sign-in.json",
  },
  {
    id: "ui-page-register",
    agent: "C-UI",
    label: "UI register page renders",
    priority: "Medium",
    fileName: "02-ui-page-register.json",
  },
  {
    id: "ui-page-testing-dashboard",
    agent: "C-UI",
    label: "UI Testing Dashboard renders",
    priority: "Low",
    fileName: "03-ui-page-testing-dashboard.json",
  },
  {
    id: "ui-page-testing-reports",
    agent: "C-UI",
    label: "UI Testing reports renders",
    priority: "Low",
    fileName: "04-ui-page-testing-reports.json",
  },
  {
    id: "ui-page-test-plans",
    agent: "C-UI",
    label: "UI Create Test Plans page renders",
    priority: "Low",
    fileName: "05-ui-page-test-plans.json",
  },
  {
    id: "ui-invalid-login-error",
    agent: "C-UI",
    label: "UI invalid login backend error",
    priority: "High",
    fileName: "06-ui-invalid-login-error.json",
  },
  {
    id: "ui-register-user",
    agent: "C-UI",
    label: "UI registration backend flow",
    priority: "High",
    fileName: "07-ui-register-user.json",
  },
  {
    id: "ui-duplicate-username-error",
    agent: "C-UI",
    label: "UI duplicate username backend error",
    priority: "High",
    fileName: "08-ui-duplicate-username-error.json",
  },
  {
    id: "ui-attempts-data",
    agent: "C-UI",
    label: "UI attempts data available",
    priority: "Medium",
    fileName: "09-ui-attempts-data.json",
  },
  {
    id: "ui-logout-flow",
    agent: "C-UI",
    label: "UI logout backend flow",
    priority: "Medium",
    fileName: "10-ui-logout-flow.json",
  },
];

const AGENTS = [...new Set(RUNNABLE_TEST_CASES.map((testCase) => testCase.agent))];

type RunResult = {
  saved: boolean;
};

type TestSetTree = {
  fileName: string;
  folderName: string;
  sourcePlans: string[];
  cases: Array<{
    fileName: string;
    label: string;
    agent: string;
    priority: string;
    id?: string;
  }>;
};

const BUILT_IN_TEST_SET_TREE: TestSetTree[] = [
  {
    fileName: "BuiltIn-API.json",
    folderName: "BuiltIn-API",
    sourcePlans: ["Hard-coded API test cases"],
    cases: RUNNABLE_TEST_CASES.filter((testCase) => testCase.agent === "C-API"),
  },
  {
    fileName: "BuiltIn-UI.json",
    folderName: "BuiltIn-UI",
    sourcePlans: ["Hard-coded UI test cases"],
    cases: RUNNABLE_TEST_CASES.filter((testCase) => testCase.agent === "C-UI"),
  },
];

export default function TestSuitesClient({ testSetTree }: { testSetTree: TestSetTree[] }) {
  const [visibleTarget, setVisibleTarget] = useState<TargetEnvironment | null>(null);
  const [runningAgent, setRunningAgent] = useState<{
    agent: AgentName;
    target: TargetEnvironment;
  } | null>(null);
  const [selectedRunnableTestCases, setSelectedRunnableTestCases] = useState<
    Record<TargetEnvironment, string[]>
  >({
    local: [],
    production: [],
  });
  const [agentStatus, setAgentStatus] = useState<Record<TargetEnvironment, string>>({
    local: "",
    production: "",
  });

  useEffect(() => {
    const hostname = window.location.hostname;
    setVisibleTarget(
      hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
        ? "local"
        : "production",
    );
  }, []);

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

  function setStatus(target: TargetEnvironment, status: string) {
    setAgentStatus((current) => ({ ...current, [target]: status }));
  }

  async function runAgent(
    agent: AgentName,
    target: TargetEnvironment,
    testCases: string[],
  ): Promise<RunResult> {
    setRunningAgent({ agent, target });
    setStatus(target, `Running ${agent} on ${target}...`);

    try {
      const response = await fetch("/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent, target, testCases }),
      });
      const data = (await response.json()) as {
        completed?: boolean;
        detail?: string;
        reportUrl?: string;
      };
      if (data.reportUrl || data.completed) {
        return { saved: true };
      }
      setStatus(target, data.detail || `${agent} completed, but no report was generated.`);
      return { saved: false };
    } catch {
      setStatus(target, `Could not start ${agent}.`);
      return { saved: false };
    } finally {
      setRunningAgent(null);
    }
  }

  async function runSelectedAgents(target: TargetEnvironment) {
    const selectedTestCases = selectedRunnableTestCases[target];
    if (selectedTestCases.length === 0) {
      setStatus(target, "Select at least one test case.");
      return;
    }

    let savedReports = 0;
    const agents = AGENTS.filter((agent) =>
      RUNNABLE_TEST_CASES.some(
        (testCase) => testCase.agent === agent && selectedTestCases.includes(testCase.id),
      ),
    );
    for (const agent of agents) {
      const agentTestCases = RUNNABLE_TEST_CASES.filter(
        (testCase) => testCase.agent === agent && selectedTestCases.includes(testCase.id),
      ).map((testCase) => testCase.id);
      const result = await runAgent(agent, target, agentTestCases);
      if (result.saved) {
        savedReports += 1;
      } else {
        return;
      }
    }

    setStatus(
      target,
      target === "local"
        ? `${savedReports} local testing report${
            savedReports === 1 ? "" : "s"
          } saved for ${selectedTestCases.length} selected test case${
            selectedTestCases.length === 1 ? "" : "s"
          }. Open Testing reports to download reports.`
        : `${savedReports} production test${
            savedReports === 1 ? "" : "s"
          } completed for ${selectedTestCases.length} selected test case${
            selectedTestCases.length === 1 ? "" : "s"
          }.`,
    );
  }

  function renderTestingCard(target: TargetEnvironment) {
    const selected = selectedRunnableTestCases[target];
    const isRunningTarget = runningAgent?.target === target;
    const visibleTestSets =
      target === "local" ? [...BUILT_IN_TEST_SET_TREE, ...testSetTree] : BUILT_IN_TEST_SET_TREE;

    return (
      <section className="card testing-card" aria-labelledby={`testing-${target}-title`}>
        <h2 id={`testing-${target}-title`}>Test Runs</h2>
        <p className="subtitle">
          Select test cases and click Run to test on {target}.
        </p>

        <section className="test-set-tree" aria-labelledby="test-set-tree-title">
          <h3 id="test-set-tree-title">Test sets</h3>
          {visibleTestSets.length > 0 ? (
              <ul className="test-set-tree-list">
                {visibleTestSets.map((testSet) => (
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
                          {testSet.cases.map((testCase) => (
                            <li className="test-set-case-item" key={testCase.fileName}>
                              {testCase.id ? (
                                <label className="testing-agent-toggle test-set-case-toggle">
                                  <input
                                    type="checkbox"
                                    checked={selected.includes(testCase.id)}
                                    onChange={() =>
                                      toggleRunnableTestCase(target, testCase.id as string)
                                    }
                                    disabled={runningAgent !== null}
                                  />
                                  <span>{testCase.label}</span>
                                </label>
                              ) : (
                                <span>{testCase.label}</span>
                              )}
                              <small>
                                {testCase.agent} | {testCase.priority} | {testCase.fileName}
                              </small>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="test-set-tree-empty">
                          No separate test case files saved for this test set yet.
                        </p>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
          ) : (
              <p className="test-set-tree-empty">
                No generated test sets found yet. Convert a test plan to create one.
              </p>
          )}
        </section>
        <button
          className="btn-primary testing-run-button"
          type="button"
          onClick={() => runSelectedAgents(target)}
          disabled={runningAgent !== null || selected.length === 0}
        >
          {isRunningTarget && runningAgent ? `Running ${runningAgent.agent}...` : "Run"}
        </button>
        {agentStatus[target] ? (
          <p className="agent-run-status" aria-live="polite">
            {agentStatus[target]}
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
