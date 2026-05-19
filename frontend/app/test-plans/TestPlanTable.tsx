"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type TestPlanFile = {
  fileName: string;
  agent: string;
  model: string;
  testSetFileName: string;
  createdAt: string;
  modifiedAt: string;
  size: number;
};

type ActionState = "archive" | "delete" | null;

type ConversionStatus = {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed";
  files: string[];
  totalFiles: number;
  completedFiles: number;
  currentFile: string;
  message: string;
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

const CONVERSION_JOB_STORAGE_KEY = "django-login-app:test-set-conversion-job";

function formatFileSize(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  return `${(size / 1024).toFixed(1)} KB`;
}

export default function TestPlanTable({ initialTestPlans }: { initialTestPlans: TestPlanFile[] }) {
  const router = useRouter();
  const [testPlans, setTestPlans] = useState(initialTestPlans);
  const [pendingAction, setPendingAction] = useState<ActionState>(null);
  const [selectedFileNames, setSelectedFileNames] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [conversionStatus, setConversionStatus] = useState<ConversionStatus | null>(null);

  useEffect(() => {
    setTestPlans(initialTestPlans);
  }, [initialTestPlans]);

  const conversionIsRunning =
    conversionStatus?.status === "queued" || conversionStatus?.status === "running";
  const actionIsDisabled = pendingAction !== null || conversionIsRunning;

  useEffect(() => {
    if (!message || conversionIsRunning) {
      return;
    }
    const timeout = window.setTimeout(() => setMessage(""), 10000);
    return () => window.clearTimeout(timeout);
  }, [conversionIsRunning, message]);

  useEffect(() => {
    const storedJobId = window.localStorage.getItem(CONVERSION_JOB_STORAGE_KEY);
    if (!storedJobId) {
      return;
    }
    setConversionStatus({
      jobId: storedJobId,
      status: "queued",
      files: [],
      totalFiles: 0,
      completedFiles: 0,
      currentFile: "",
      message: "Checking conversion status...",
    });
  }, []);

  useEffect(() => {
    function handleConversionJobCreated(event: Event) {
      const jobId =
        event instanceof CustomEvent && typeof event.detail?.jobId === "string"
          ? event.detail.jobId
          : window.localStorage.getItem(CONVERSION_JOB_STORAGE_KEY);
      if (!jobId) {
        return;
      }
      setConversionStatus({
        jobId,
        status: "queued",
        files: [],
        totalFiles: 0,
        completedFiles: 0,
        currentFile: "",
        message: "Checking conversion status...",
      });
    }

    window.addEventListener("test-set-conversion-job-created", handleConversionJobCreated);
    return () =>
      window.removeEventListener("test-set-conversion-job-created", handleConversionJobCreated);
  }, []);

  const updateConvertedTestPlans = useCallback(
    (data: ConversionStatus) => {
      const testSetsByPlan = new Map(
        (data.testSets || []).map((testSet) => [testSet.sourcePlan, testSet.fileName]),
      );
      setTestPlans((current) =>
        current.map((testPlan) =>
          testSetsByPlan.has(testPlan.fileName)
            ? {
                ...testPlan,
                testSetFileName: testSetsByPlan.get(testPlan.fileName) || testPlan.testSetFileName,
              }
            : testPlan,
        ),
      );
      setSelectedFileNames((current) =>
        current.filter((fileName) => !testSetsByPlan.has(fileName)),
      );
      router.refresh();
    },
    [router],
  );

  useEffect(() => {
    function handleConversionCompleted(event: Event) {
      if (!(event instanceof CustomEvent)) {
        return;
      }
      updateConvertedTestPlans(event.detail as ConversionStatus);
    }

    window.addEventListener("test-set-conversion-completed", handleConversionCompleted);
    return () =>
      window.removeEventListener("test-set-conversion-completed", handleConversionCompleted);
  }, [updateConvertedTestPlans]);

  const updateConversionFromStatus = useCallback((data: ConversionStatus) => {
    setConversionStatus(data);
    setMessage(data.message || "");

    if (data.status === "completed") {
      window.localStorage.removeItem(CONVERSION_JOB_STORAGE_KEY);
      updateConvertedTestPlans(data);
    }

    if (data.status === "failed") {
      window.localStorage.removeItem(CONVERSION_JOB_STORAGE_KEY);
      setMessage(data.detail || data.message || "Could not create test set.");
    }
  }, [updateConvertedTestPlans]);

  useEffect(() => {
    if (!conversionStatus?.jobId || !conversionIsRunning) {
      return;
    }

    let cancelled = false;

    async function loadConversionStatus() {
      try {
        const response = await fetch(
          `/api/agents/test-sets?jobId=${encodeURIComponent(conversionStatus?.jobId || "")}`,
          { cache: "no-store" },
        );
        const data = (await response.json()) as ConversionStatus & { detail?: string };
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          window.localStorage.removeItem(CONVERSION_JOB_STORAGE_KEY);
          setConversionStatus(null);
          setMessage(data.detail || "Conversion status is no longer available.");
          return;
        }
        updateConversionFromStatus(data);
      } catch {
        if (!cancelled) {
          setMessage("Could not refresh conversion status.");
        }
      }
    }

    void loadConversionStatus();
    const interval = window.setInterval(loadConversionStatus, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [conversionIsRunning, conversionStatus?.jobId, updateConversionFromStatus]);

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
          onClick={() => runAction("archive")}
          disabled={actionIsDisabled || selectedFileNames.length === 0}
        >
          {pendingAction === "archive" ? "Archiving..." : "Archive selected"}
        </button>
        <button
          className="test-plan-action test-plan-action-danger"
          type="button"
          onClick={() => runAction("delete")}
          disabled={actionIsDisabled || selectedFileNames.length === 0}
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
                  disabled={actionIsDisabled}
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
                    disabled={actionIsDisabled}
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
