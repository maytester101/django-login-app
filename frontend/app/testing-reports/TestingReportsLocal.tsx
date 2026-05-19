"use client";

import { useMemo, useState } from "react";

type TestingReport = {
  fileName: string;
  modifiedAt: string;
  size: number;
  failedCount: number;
};

type FailedCaseSummary = {
  index: number;
  id: string;
  name: string;
  evidence: string;
};

function formatFileSize(size: number): string {
  if (size < 1024) {
    return `${size} B`;
  }
  return `${(size / 1024).toFixed(1)} KB`;
}

function parseFailedCases(report: string): FailedCaseSummary[] {
  const failed: FailedCaseSummary[] = [];
  let index = 0;
  for (const line of report.split("\n")) {
    if (!line.startsWith("FAIL |")) continue;
    index += 1;
    const parts = line.split(" | ");
    let id = "";
    let name = "Unknown failed test";
    let evidence = "";
    if (parts.length >= 4 && parts[1].startsWith("[") && parts[1].endsWith("]")) {
      id = parts[1].slice(1, -1);
      name = parts[2] || name;
      evidence = parts.slice(3).join(" | ");
    } else {
      name = parts[1] || name;
      evidence = parts.slice(2).join(" | ");
    }
    failed.push({ index, id, name, evidence });
  }
  return failed;
}

export default function TestingReportsLocal({ reports }: { reports: TestingReport[] }) {
  const [previewFileName, setPreviewFileName] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [openFailedCase, setOpenFailedCase] = useState<number | null>(null);
  const [failedCaseContent, setFailedCaseContent] = useState<Record<number, string>>({});
  const [failedCaseError, setFailedCaseError] = useState<Record<number, string>>({});
  const [failedCaseLoading, setFailedCaseLoading] = useState<number | null>(null);

  const failedCases = useMemo(
    () => (previewContent ? parseFailedCases(previewContent) : []),
    [previewContent],
  );

  function closePreview() {
    setPreviewFileName(null);
    setPreviewContent("");
    setPreviewError("");
    setOpenFailedCase(null);
    setFailedCaseContent({});
    setFailedCaseError({});
    setFailedCaseLoading(null);
  }

  async function loadPreview(fileName: string) {
    if (previewFileName === fileName) {
      closePreview();
      return;
    }

    setPreviewFileName(fileName);
    setPreviewContent("");
    setPreviewError("");
    setOpenFailedCase(null);
    setFailedCaseContent({});
    setFailedCaseError({});
    setFailedCaseLoading(null);
    setIsLoading(true);

    try {
      const params = new URLSearchParams({ file: fileName });
      const response = await fetch(`/api/agents/reports?${params.toString()}`, {
        cache: "no-store",
      });
      const text = await response.text();
      if (!response.ok) {
        setPreviewError(text || "Could not load report.");
        return;
      }
      setPreviewContent(text);
    } catch {
      setPreviewError("Could not load report.");
    } finally {
      setIsLoading(false);
    }
  }

  async function toggleFailedCase(fileName: string, caseIndex: number) {
    if (openFailedCase === caseIndex) {
      setOpenFailedCase(null);
      return;
    }
    setOpenFailedCase(caseIndex);

    if (failedCaseContent[caseIndex] !== undefined) {
      return;
    }

    setFailedCaseLoading(caseIndex);
    setFailedCaseError((prev) => ({ ...prev, [caseIndex]: "" }));

    try {
      const params = new URLSearchParams({
        file: fileName,
        failedCase: String(caseIndex),
      });
      const response = await fetch(`/api/agents/reports?${params.toString()}`, {
        cache: "no-store",
      });
      const text = await response.text();
      if (!response.ok) {
        setFailedCaseError((prev) => ({
          ...prev,
          [caseIndex]: text || "Could not load failed case details.",
        }));
        return;
      }
      setFailedCaseContent((prev) => ({ ...prev, [caseIndex]: text }));
    } catch {
      setFailedCaseError((prev) => ({
        ...prev,
        [caseIndex]: "Could not load failed case details.",
      }));
    } finally {
      setFailedCaseLoading(null);
    }
  }

  if (reports.length === 0) {
    return (
      <p className="findings-count-note">
        No testing reports found yet. Run a saved test run from the Test Runs page to create one.
      </p>
    );
  }

  return (
    <ul className="testing-report-list">
      {reports.map((report) => {
        const isReportPreviewed = previewFileName === report.fileName;
        return (
          <li key={report.fileName} className="testing-report-item">
            <button
              type="button"
              className="testing-report-link"
              onClick={() => loadPreview(report.fileName)}
              aria-expanded={isReportPreviewed}
            >
              {report.fileName}
            </button>
            <span>
              {new Date(report.modifiedAt).toLocaleString()} ·{" "}
              {formatFileSize(report.size)}
              {report.failedCount > 0
                ? ` · ${report.failedCount} failed test case${
                    report.failedCount === 1 ? "" : "s"
                  }`
                : ""}
            </span>
            {isReportPreviewed ? (
              <div className="testing-report-preview-wrap" aria-live="polite">
                <div className="testing-report-preview-header">
                  <strong>Report: {report.fileName}</strong>
                  <button
                    type="button"
                    className="testing-report-preview-close"
                    onClick={closePreview}
                  >
                    Close preview
                  </button>
                </div>
                {isLoading ? (
                  <p className="findings-count-note testing-report-preview-loading">
                    Loading...
                  </p>
                ) : previewError ? (
                  <p className="findings-count-note testing-report-preview-loading">
                    {previewError}
                  </p>
                ) : (
                  <>
                    <pre className="testing-report-preview">{previewContent}</pre>
                    {failedCases.length > 0 ? (
                      <div className="failed-case-section">
                        <h3 className="failed-case-section-title">
                          Failed test case details ({failedCases.length})
                        </h3>
                        <p className="findings-count-note">
                          Each failure includes the full test case, the step that failed, and
                          recommendations.
                        </p>
                        <ul className="failed-case-list">
                          {failedCases.map((failedCase) => {
                            const isOpen = openFailedCase === failedCase.index;
                            const content = failedCaseContent[failedCase.index];
                            const error = failedCaseError[failedCase.index];
                            const loading = failedCaseLoading === failedCase.index;
                            return (
                              <li
                                key={failedCase.index}
                                className="failed-case-item"
                              >
                                <button
                                  type="button"
                                  className="failed-case-toggle"
                                  aria-expanded={isOpen}
                                  onClick={() =>
                                    toggleFailedCase(report.fileName, failedCase.index)
                                  }
                                >
                                  <span className="failed-case-toggle-index">
                                    #{failedCase.index}
                                  </span>
                                  <span className="failed-case-toggle-name">
                                    {failedCase.name}
                                  </span>
                                  <span className="failed-case-toggle-id">
                                    {failedCase.id || "no id"}
                                  </span>
                                </button>
                                {failedCase.evidence ? (
                                  <p className="failed-case-evidence">
                                    Evidence: {failedCase.evidence}
                                  </p>
                                ) : null}
                                {isOpen ? (
                                  loading ? (
                                    <p className="findings-count-note">Loading details...</p>
                                  ) : error ? (
                                    <p className="findings-count-note">{error}</p>
                                  ) : content ? (
                                    <pre className="failed-case-detail">{content}</pre>
                                  ) : null
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
