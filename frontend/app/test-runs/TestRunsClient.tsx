"use client";

import { useEffect, useState } from "react";

type TargetEnvironment = "local" | "production";

type TestRunCase = {
  id: string;
  agent: string;
  label: string;
  priority: string;
  fileName: string;
};

type SavedTestRun = {
  id: string;
  createdAt: string;
  name: string;
  target: TargetEnvironment;
  cases: TestRunCase[];
};

const TEST_RUN_STORAGE_KEY = "django-login-app:test-run";
const TEST_RUNS_STORAGE_KEY = "django-login-app:test-runs";

export default function TestRunsClient() {
  const [testRuns, setTestRuns] = useState<SavedTestRun[]>([]);
  const [selectedTestRunId, setSelectedTestRunId] = useState("");
  const [runningTestRunId, setRunningTestRunId] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const rawTestRuns = window.localStorage.getItem(TEST_RUNS_STORAGE_KEY);
    const rawLegacyTestRun = window.localStorage.getItem(TEST_RUN_STORAGE_KEY);
    const loadedRuns: SavedTestRun[] = [];

    if (rawTestRuns) {
      try {
        const parsed = JSON.parse(rawTestRuns) as SavedTestRun[];
        if (Array.isArray(parsed)) {
          loadedRuns.push(...parsed.filter((testRun) => Array.isArray(testRun.cases)));
        }
      } catch {
        setStatus("Could not load saved test runs.");
      }
    }

    if (loadedRuns.length === 0 && rawLegacyTestRun) {
      try {
        const parsed = JSON.parse(rawLegacyTestRun) as SavedTestRun;
        if (Array.isArray(parsed.cases)) {
          loadedRuns.push({
            ...parsed,
            id: parsed.id || `TestRun-${Date.now()}`,
            name: parsed.name || "Untitled Test Run",
          });
        }
      } catch {
        setStatus("Could not load the saved test run.");
      }
    }

    setTestRuns(loadedRuns);
    setSelectedTestRunId(loadedRuns[0]?.id || "");
  }, []);

  const selectedTestRun =
    testRuns.find((testRun) => testRun.id === selectedTestRunId) || testRuns[0] || null;

  async function runSelectedTestRun() {
    if (!selectedTestRun) {
      setStatus("Select a test run.");
      return;
    }
    if (selectedTestRun.cases.length === 0) {
      setStatus("Selected test run has no test cases.");
      return;
    }

    setRunningTestRunId(selectedTestRun.id);
    setStatus(`Running ${selectedTestRun.name}...`);

    try {
      const response = await fetch("/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agent: "mixed",
          target: selectedTestRun.target,
          testRunName: selectedTestRun.name,
          testCases: selectedTestRun.cases.map((testCase) => testCase.id),
        }),
      });
      const data = (await response.json()) as {
        completed?: boolean;
        detail?: string;
        reportUrl?: string;
      };

      if (response.ok && (data.reportUrl || data.completed)) {
        setStatus(`Created one report for ${selectedTestRun.name}.`);
        return;
      }
      setStatus(data.detail || "Could not run selected test run.");
    } catch {
      setStatus("Could not run selected test run.");
    } finally {
      setRunningTestRunId(null);
    }
  }

  return (
    <div className="centered-page">
      <main className="home-stack">
        <section className="card testing-card" aria-labelledby="test-runs-title">
          <h2 id="test-runs-title">Test Runs</h2>
          <p className="subtitle">
            Select a saved test run and run all test cases inside it together.
          </p>

          {testRuns.length > 0 ? (
            <>
              <div className="test-run-list" aria-label="Saved test runs">
                {testRuns.map((testRun) => (
                  <label className="testing-agent-toggle test-run-select-all" key={testRun.id}>
                    <input
                      type="radio"
                      name="test-run"
                      checked={selectedTestRun?.id === testRun.id}
                      onChange={() => setSelectedTestRunId(testRun.id)}
                      disabled={runningTestRunId !== null}
                    />
                    <span>
                      {testRun.name} ({testRun.cases.length} case
                      {testRun.cases.length === 1 ? "" : "s"})
                    </span>
                  </label>
                ))}
              </div>

              {selectedTestRun ? (
                <div className="test-run-detail">
                  <div className="test-run-summary">
                    <span>Target: {selectedTestRun.target}</span>
                    <span>Created: {new Date(selectedTestRun.createdAt).toLocaleString()}</span>
                  </div>
                  <ul className="test-set-case-list test-run-case-list">
                    {selectedTestRun.cases.map((testCase) => (
                      <li className="test-set-case-item" key={testCase.id}>
                        <span>{testCase.label}</span>
                        <small>
                          {testCase.agent} | {testCase.priority} | {testCase.fileName}
                        </small>
                      </li>
                    ))}
                  </ul>
                  <button
                    className="btn-primary testing-run-button"
                    type="button"
                    onClick={runSelectedTestRun}
                    disabled={runningTestRunId !== null}
                  >
                    {runningTestRunId === selectedTestRun.id ? "Running..." : "Run Test Run"}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <p className="test-set-tree-empty">
              No test runs found. Select test cases from Test Suites and create a new test run.
            </p>
          )}

          {status ? (
            <p className="agent-run-status" aria-live="polite">
              {status}
            </p>
          ) : null}
        </section>
      </main>
    </div>
  );
}
