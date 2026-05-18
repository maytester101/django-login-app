"use client";

import { useEffect, useState } from "react";

type TestPlanFile = {
  fileName: string;
  agent: string;
  model: string;
  testSetFileName: string;
  createdAt: string;
  modifiedAt: string;
  size: number;
};

type ActionState = "archive" | "delete" | "create-test-set" | null;

function formatFileSize(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  return `${(size / 1024).toFixed(1)} KB`;
}

export default function TestPlanTable({ initialTestPlans }: { initialTestPlans: TestPlanFile[] }) {
  const [testPlans, setTestPlans] = useState(initialTestPlans);
  const [pendingAction, setPendingAction] = useState<ActionState>(null);
  const [selectedFileNames, setSelectedFileNames] = useState<string[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!message) {
      return;
    }
    const timeout = window.setTimeout(() => setMessage(""), 10000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  function toggleTestPlan(fileName: string) {
    setSelectedFileNames((current) =>
      current.includes(fileName)
        ? current.filter((selectedFileName) => selectedFileName !== fileName)
        : [...current, fileName],
    );
  }

  function toggleAllTestPlans() {
    setSelectedFileNames((current) =>
      current.length === testPlans.length ? [] : testPlans.map((testPlan) => testPlan.fileName),
    );
  }

  async function runAction(action: "archive" | "delete") {
    if (selectedFileNames.length === 0) {
      return;
    }
    if (
      action === "delete" &&
      !window.confirm(
        `Delete ${selectedFileNames.length} selected test plan${
          selectedFileNames.length === 1 ? "" : "s"
        }? This cannot be undone.`,
      )
    ) {
      return;
    }

    setPendingAction(action);
    setMessage("");

    const completedFileNames: string[] = [];
    let failedCount = 0;

    try {
      for (const fileName of selectedFileNames) {
        const response = await fetch(
          `/api/agents/test-cases?file=${encodeURIComponent(fileName)}`,
          { method: action === "archive" ? "PATCH" : "DELETE" },
        );
        if (response.ok) {
          completedFileNames.push(fileName);
        } else {
          failedCount += 1;
        }
      }

      setTestPlans((current) =>
        current.filter((testPlan) => !completedFileNames.includes(testPlan.fileName)),
      );
      setSelectedFileNames((current) =>
        current.filter((fileName) => !completedFileNames.includes(fileName)),
      );
      setMessage(
        `${action === "archive" ? "Archived" : "Deleted"} ${
          completedFileNames.length
        } test plan${completedFileNames.length === 1 ? "" : "s"}${
          failedCount > 0 ? `; ${failedCount} failed.` : "."
        }`,
      );
    } catch {
      setMessage(`Could not ${action} test plan.`);
    } finally {
      setPendingAction(null);
    }
  }

  async function createTestSet() {
    if (selectedFileNames.length === 0) {
      return;
    }

    setPendingAction("create-test-set");
    setMessage("Creating test set from selected test plans...");

    try {
      const response = await fetch("/api/agents/test-sets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: selectedFileNames }),
      });
      const data = (await response.json()) as {
        detail?: string;
        fileName?: string;
        path?: string;
        testSets?: Array<{
          sourcePlan: string;
          fileName: string;
          path: string;
          caseFolder?: string;
          caseFiles?: string[];
        }>;
      };
      if (!response.ok || (!data.fileName && !data.testSets?.length)) {
        setMessage(data.detail || "Could not create test set.");
        return;
      }
      const testSetsByPlan = new Map(
        (data.testSets || []).map((testSet) => [testSet.sourcePlan, testSet.fileName]),
      );
      setTestPlans((current) =>
        current.map((testPlan) =>
          selectedFileNames.includes(testPlan.fileName)
            ? {
                ...testPlan,
                testSetFileName:
                  testSetsByPlan.get(testPlan.fileName) || (data.fileName as string),
              }
            : testPlan,
        ),
      );
      setMessage(
        data.testSets && data.testSets.length > 1
          ? `Created ${data.testSets.length} test sets and separate test case folders in testSets/.`
          : `Created test set ${data.fileName} and separate test case files in ${
              data.testSets?.[0]?.caseFolder || data.path || "testSets/"
            }.`,
      );
    } catch {
      setMessage("Could not create test set.");
    } finally {
      setPendingAction(null);
    }
  }

  if (testPlans.length === 0) {
    return (
      <p className="findings-count-note">
        No test plans found yet. Create a test plan above to generate one.
      </p>
    );
  }

  const allSelected = selectedFileNames.length === testPlans.length;

  return (
    <>
      <div className="test-plan-table-toolbar">
        <span>
          {selectedFileNames.length} selected
        </span>
        <button
          className="test-plan-action"
          type="button"
          onClick={createTestSet}
          disabled={pendingAction !== null || selectedFileNames.length === 0}
        >
          {pendingAction === "create-test-set" ? "Converting..." : "Convert to Test Set"}
        </button>
        <button
          className="test-plan-action"
          type="button"
          onClick={() => runAction("archive")}
          disabled={pendingAction !== null || selectedFileNames.length === 0}
        >
          {pendingAction === "archive" ? "Archiving..." : "Archive selected"}
        </button>
        <button
          className="test-plan-action test-plan-action-danger"
          type="button"
          onClick={() => runAction("delete")}
          disabled={pendingAction !== null || selectedFileNames.length === 0}
        >
          {pendingAction === "delete" ? "Deleting..." : "Delete selected"}
        </button>
      </div>
      {message ? (
        <p className="findings-count-note test-plan-table-status" aria-live="polite">
          {message}
        </p>
      ) : null}
      <div className="test-plan-table-wrap">
        <table className="test-plan-table">
          <thead>
            <tr>
              <th scope="col" className="test-plan-select-cell">
                <input
                  aria-label="Select all test plans"
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAllTestPlans}
                  disabled={pendingAction !== null}
                />
              </th>
              <th scope="col">Test plan</th>
              <th scope="col">Agent</th>
              <th scope="col">Model</th>
              <th scope="col">Created</th>
              <th scope="col">Modified</th>
              <th scope="col">Size</th>
              <th scope="col">Test set</th>
            </tr>
          </thead>
          <tbody>
            {testPlans.map((testPlan) => (
              <tr key={testPlan.fileName}>
                <td className="test-plan-select-cell">
                  <input
                    aria-label={`Select ${testPlan.fileName}`}
                    type="checkbox"
                    checked={selectedFileNames.includes(testPlan.fileName)}
                    onChange={() => toggleTestPlan(testPlan.fileName)}
                    disabled={pendingAction !== null}
                  />
                </td>
                <td className="test-plan-file-name">
                  <a
                    href={`/api/agents/test-cases?file=${encodeURIComponent(
                      testPlan.fileName,
                    )}`}
                  >
                    {testPlan.fileName}
                  </a>
                </td>
                <td>{testPlan.agent}</td>
                <td>{testPlan.model}</td>
                <td>{new Date(testPlan.createdAt).toLocaleString()}</td>
                <td>{new Date(testPlan.modifiedAt).toLocaleString()}</td>
                <td>{formatFileSize(testPlan.size)}</td>
                <td>{testPlan.testSetFileName || "Not converted"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
