import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import TestSuitesClient from "./TestSuitesClient";

export const metadata = {
  title: "Test Suites - django-login-app",
  description: "Build test runs from available local and production test suites.",
};

export const dynamic = "force-dynamic";

const TEST_SET_FILE_PATTERN = /^TestSet-\d+\.json$/;
const TEST_CASE_FILE_PATTERN = /^\d+-[a-z0-9-]+\.json$/;

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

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
    details: JsonValue;
  }>;
};

function isObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readString(value: JsonValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function readNumber(value: JsonValue | undefined): number | null {
  return typeof value === "number" ? value : null;
}

const RUNNABLE_TEST_CASE_IDS = new Set([
  "api-csrf-cors",
  "api-invalid-login",
  "api-register-valid-user",
  "api-me-current-user",
  "api-attempts-scoped",
  "api-duplicate-username",
  "api-logout-with-csrf",
  "api-attempts-isolated",
  "ui-page-sign-in",
  "ui-page-register",
  "ui-page-testing-reports",
  "ui-page-test-plans",
  "ui-page-charts",
  "api-charts-public",
  "api-charts-community",
  "api-charts-requires-auth",
  "api-charts-create",
  "ui-invalid-login-error",
  "ui-register-user",
  "ui-duplicate-username-error",
  "ui-attempts-data",
  "ui-logout-flow",
]);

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

function generatedCaseIsAutomatable(testCase: { id: string; label: string; expected: string; runnerType: string; path: string; expectedStatus: number | null; expectedText: string }): boolean {
  if (testCase.runnerType === "api") {
    return Boolean(testCase.path && testCase.expectedStatus !== null);
  }
  if (testCase.runnerType === "page") {
    return Boolean(testCase.path && testCase.expectedText);
  }
  return Boolean(inferGeneratedPagePath(testCase) && (testCase.expectedText || testCase.expected));
}

async function loadTestSetTree(): Promise<TestSetTree[]> {
  const repoRoot = resolve(process.cwd(), "..");
  const testSetsDir = resolve(repoRoot, "testSets");

  try {
    const entries = await readdir(testSetsDir, { withFileTypes: true });
    const testSetFiles = entries
      .filter((entry) => entry.isFile() && TEST_SET_FILE_PATTERN.test(entry.name))
      .map((entry) => entry.name);

    const testSets = await Promise.all(
      testSetFiles.map(async (fileName) => {
        const folderName = fileName.replace(/\.json$/, "");
        const testSetContent = await readFile(resolve(testSetsDir, fileName), "utf8");
        const parsed = JSON.parse(testSetContent) as JsonValue;
        const sourcePlans =
          isObject(parsed) && Array.isArray(parsed.sourcePlans)
            ? parsed.sourcePlans.filter(
                (sourcePlan): sourcePlan is string => typeof sourcePlan === "string",
              )
            : [];

        let caseFileNames: string[] = [];
        try {
          const caseEntries = await readdir(resolve(testSetsDir, folderName), {
            withFileTypes: true,
          });
          caseFileNames = caseEntries
            .filter((entry) => entry.isFile() && TEST_CASE_FILE_PATTERN.test(entry.name))
            .map((entry) => entry.name)
            .sort();
        } catch {
          caseFileNames = [];
        }

        const cases = await Promise.all(
          caseFileNames.map(async (caseFileName) => {
            const content = await readFile(
              resolve(testSetsDir, folderName, caseFileName),
              "utf8",
            );
            const parsedCase = JSON.parse(content) as JsonValue;
            const caseFile = isObject(parsedCase) ? parsedCase : {};
            const testCase = isObject(caseFile.case) ? caseFile.case : {};
            const rawCaseId = readString(testCase.id) || caseFileName;
            const caseId = `${folderName}/${rawCaseId}`;
            const label = readString(testCase.label) || rawCaseId;
            const generatedCase = {
              id: rawCaseId,
              label,
              expected: readString(testCase.expected),
              runnerType: readString(testCase.runnerType),
              path: readString(testCase.path),
              expectedStatus: readNumber(testCase.expectedStatus),
              expectedText: readString(testCase.expectedText),
            };
            const runnableId = RUNNABLE_TEST_CASE_IDS.has(rawCaseId)
              ? rawCaseId
              : generatedCaseIsAutomatable(generatedCase)
                ? `generated:${folderName}:${rawCaseId}`
                : "";
            return {
              id: caseId,
              runnableId,
              fileName: caseFileName,
              label,
              agent: readString(testCase.agent) || readString(caseFile.agent) || "Unknown",
              priority: readString(testCase.priority) || "Unprioritized",
              details: testCase as JsonValue,
            };
          }),
        );

        return {
          fileName,
          folderName,
          sourcePlans,
          cases,
        };
      }),
    );

    return testSets.sort((a, b) => b.fileName.localeCompare(a.fileName));
  } catch {
    return [];
  }
}

export default async function TestSuitesPage() {
  const testSetTree = await loadTestSetTree();
  return <TestSuitesClient testSetTree={testSetTree} />;
}
