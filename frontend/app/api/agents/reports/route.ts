import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import {
  getBlueprint,
  selectFailedStepIndex,
  selectRecommendations,
} from "../test-case-blueprints";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LOG_LINES_PER_CASE = 50;
const RULE = "-".repeat(72);

async function readRunnerLogLines(repoRoot: string): Promise<string[]> {
  const logPath = resolve(repoRoot, "logs", "test-runner.log");
  try {
    const content = await readFile(logPath, "utf8");
    return content.split("\n").filter((line) => line.trim().length > 0);
  } catch {
    return [];
  }
}

function findMatchingLogLines(
  logLines: string[],
  runId: string,
  caseName: string,
): string[] {
  const matches: string[] = [];
  for (const line of logLines) {
    if (!line.includes(runId)) continue;
    if (caseName && !line.includes(caseName)) continue;
    matches.push(line);
    if (matches.length >= MAX_LOG_LINES_PER_CASE) break;
  }
  return matches;
}

const REPORT_FILE_PATTERN =
  /^(?:TestRunReport|(?:C-(?:API|UI)|mixed)-(?:local|production))(?:-[a-z0-9-]+)?-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/;

function failedCaseLines(report: string): string[] {
  return report.split("\n").filter((line) => line.startsWith("FAIL |"));
}

function resultLines(report: string): string[] {
  return report.split("\n").filter((line) => line.includes("Result: FAIL"));
}

function splitFailedLine(line: string): { id: string; name: string; evidence: string } {
  const parts = line.split(" | ");
  if (
    parts.length >= 4 &&
    parts[1].startsWith("[") &&
    parts[1].endsWith("]")
  ) {
    return {
      id: parts[1].slice(1, -1),
      name: parts[2] || "Unknown failed test",
      evidence: parts.slice(3).join(" | "),
    };
  }
  return {
    id: "",
    name: parts[1] || "Unknown failed test",
    evidence: parts.slice(2).join(" | "),
  };
}

async function buildFailedCaseLog(
  repoRoot: string,
  report: string,
  caseNumber: number,
  runnerLogLines: string[],
  runId: string,
): Promise<string> {
  const failedLines = failedCaseLines(report);
  const failedLine = failedLines[caseNumber - 1];
  if (!failedLine) {
    return "Failed test case log was not found.\n";
  }

  const failedCase = splitFailedLine(failedLine);
  const blueprint = await getBlueprint(repoRoot, failedCase.id, failedCase.name);
  const failedStepIndex = selectFailedStepIndex(blueprint, failedCase.evidence);
  const recommendations = selectRecommendations(blueprint, failedCase.evidence);

  const metadata = report
    .split("\n")
    .filter((line) =>
      ["Agent:", "Environment:", "Test run:", "Created:"].some((prefix) =>
        line.startsWith(prefix),
      ),
    );

  const matchingLogs = findMatchingLogLines(
    runnerLogLines,
    runId,
    failedCase.id || failedCase.name,
  );

  const renderStep = (step: { step: string; expected: string }, index: number) => {
    const status = index === failedStepIndex ? "FAIL" : "OK  ";
    const marker = index === failedStepIndex ? "  <-- failed here" : "";
    const lines = [`[${String(index + 1).padStart(2, "0")}] ${status}  ${step.step}${marker}`];
    if (step.expected) {
      lines.push(`            Expected: ${step.expected}`);
    }
    return lines.join("\n");
  };

  const lines: string[] = [
    "FAILED TEST CASE REPORT",
    "=".repeat(72),
    "",
    `Test case: ${blueprint.title || failedCase.name}`,
    `ID:        ${blueprint.id || "(unknown)"}`,
    `Category:  ${blueprint.category}`,
    ...metadata,
    `Run id:    ${runId}`,
    "",
    RULE,
    "Description",
    RULE,
    blueprint.description,
    "",
    RULE,
    "Steps",
    RULE,
    ...blueprint.steps.map(renderStep),
    "",
    RULE,
    "Failed step",
    RULE,
    `Step ${failedStepIndex + 1} of ${blueprint.steps.length}: ${
      blueprint.steps[failedStepIndex]?.step || "(unknown step)"
    }`,
    blueprint.steps[failedStepIndex]?.expected
      ? `Expected:  ${blueprint.steps[failedStepIndex].expected}`
      : "",
    `Evidence:  ${failedCase.evidence || "No additional evidence captured."}`,
    "",
    RULE,
    "Recommendations",
    RULE,
    ...(recommendations.length > 0
      ? recommendations.map((rec, index) => `${index + 1}. ${rec}`)
      : ["1. No specific recommendation registered. Review the evidence above and the runner log."]),
    "",
    RULE,
    "Raw failed result line",
    RULE,
    failedLine,
    "",
    RULE,
    "Failure summary from report",
    RULE,
    ...(resultLines(report).length > 0 ? resultLines(report) : ["(no summary lines)"]),
    "",
    RULE,
    "Matching test runner log entries",
    RULE,
    ...(matchingLogs.length > 0
      ? matchingLogs
      : [
          "(no matching log lines)",
          `Hint: /api/logs?file=test-runner&filter=${encodeURIComponent(runId)} shows the full run log.`,
        ]),
    "",
  ];

  return lines.filter((line) => line !== "").length === 0 ? "" : lines.join("\n");
}

function buildErrorLog(report: string, fileName: string, origin: string): string {
  const failedLines = failedCaseLines(report);
  const failures = resultLines(report);

  if (failedLines.length === 0 && failures.length === 0) {
    return "No failed test cases were found in this report.\n";
  }

  const lines = ["Failed test case error log", ""];
  if (failures.length > 0) {
    lines.push("Report failure summary:", ...failures, "");
  }

  failedLines.forEach((line, index) => {
    const failedCase = splitFailedLine(line);
    const params = new URLSearchParams({
      file: fileName,
      failedCase: String(index + 1),
    });
    lines.push(
      `Failed test ${index + 1}: ${failedCase.name}`,
      `Evidence: ${failedCase.evidence || "No additional evidence captured."}`,
      `Application log: ${origin}/api/agents/reports?${params.toString()}`,
      "",
    );
  });

  return lines.join("\n");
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

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Report downloads are local-only. Open the app from http://localhost:3002 to use them.",
      },
      { status: 403 },
    );
  }

  const fileName = request.nextUrl.searchParams.get("file") || "";
  if (!REPORT_FILE_PATTERN.test(fileName)) {
    return NextResponse.json({ detail: "Unknown testing report." }, { status: 400 });
  }

  const repoRoot = resolve(process.cwd(), "..");
  const reportPath = resolve(repoRoot, "testRunReports", fileName);

  try {
    const report = await readFile(reportPath, "utf8");
    const errorsOnly = request.nextUrl.searchParams.get("errors") === "1";
    const failedCase = Number(request.nextUrl.searchParams.get("failedCase") || "0");
    const failedCaseOnly = Number.isInteger(failedCase) && failedCase > 0;
    const runnerLogLines = failedCaseOnly ? await readRunnerLogLines(repoRoot) : [];
    const responseBody = failedCaseOnly
      ? await buildFailedCaseLog(repoRoot, report, failedCase, runnerLogLines, fileName)
      : errorsOnly
        ? buildErrorLog(report, fileName, request.nextUrl.origin)
        : report;
    const downloadName = failedCaseOnly
      ? `${fileName}-failed-case-${failedCase}.log`
      : errorsOnly
        ? `${fileName}-errors.log`
        : fileName;

    return new NextResponse(responseBody, {
      headers: {
        "Content-Disposition": `inline; filename="${downloadName}"`,
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  } catch {
    return NextResponse.json({ detail: "Testing report was not found." }, { status: 404 });
  }
}
