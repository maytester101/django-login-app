import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { getLocalModels } from "../../../../lib/app-config";
import { logEvent } from "../../../../lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_PLAN_FILE_PATTERN =
  /^(?:TestPlan-\d+|(?:TestPlan-|Suite-)?(?:C-(API|UI)-)?local-[a-zA-Z0-9_-]+-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2})\.md$/;

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

type DerivedTestPlan = {
  sourcePlan: string;
  agent: string;
  environment: string;
  model: string;
  cases: JsonValue;
};

type SavedTestSet = {
  sourcePlan: string;
  fileName: string;
  path: string;
  caseFolder: string;
  caseFiles: string[];
};

type ConversionJobStatus = "queued" | "running" | "completed" | "failed";

type ConversionJob = {
  id: string;
  status: ConversionJobStatus;
  files: string[];
  totalFiles: number;
  completedFiles: number;
  currentFile: string;
  message: string;
  detail: string;
  testSets: SavedTestSet[];
  createdAt: string;
  updatedAt: string;
};

const conversionJobs =
  (globalThis as typeof globalThis & { testSetConversionJobs?: Map<string, ConversionJob> })
    .testSetConversionJobs ?? new Map<string, ConversionJob>();

(globalThis as typeof globalThis & { testSetConversionJobs?: Map<string, ConversionJob> })
  .testSetConversionJobs = conversionJobs;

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

function parseJson(text: string): JsonValue {
  if (!text) return null;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return null;
  }
}

function isObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readMarkdownField(content: string, field: string): string {
  const escapedField = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(new RegExp(`^${escapedField}:\\s*(.+)$`, "m"));
  return match?.[1]?.trim() || "";
}

function inferAgentFromFileName(fileName: string): string {
  const match = fileName.match(/C-(API|UI)-/);
  return match ? `C-${match[1]}` : "C-API";
}

async function normalizeModel(model: string): Promise<string> {
  const allowed = await getLocalModels();
  if (allowed.includes(model)) {
    return model;
  }
  return allowed[0] || "qwen2.5:14b";
}

function sanitizeFilePart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function readCaseField(testCase: JsonValue, field: string): string {
  if (!isObject(testCase)) {
    return "";
  }
  const value = testCase[field];
  return typeof value === "string" ? value : "";
}

function extractDerivedCases(value: JsonValue): JsonValue[] | null {
  if (Array.isArray(value)) {
    return value;
  }
  if (!isObject(value)) {
    return null;
  }

  const directCases = value.cases || value.testCases || value.test_cases;
  if (Array.isArray(directCases)) {
    return directCases;
  }

  const nestedTestSet = value.testSet || value.test_set || value.testSuite || value.test_suite;
  if (isObject(nestedTestSet)) {
    const nestedCases = nestedTestSet.cases || nestedTestSet.testCases || nestedTestSet.test_cases;
    if (Array.isArray(nestedCases)) {
      return nestedCases;
    }
  }

  return null;
}

async function getNextTestSetFileName(testSetsDir: string): Promise<string> {
  try {
    const entries = await readdir(testSetsDir);
    const highest = entries.reduce((currentHighest, entry) => {
      const match = entry.match(/^TestSet-(\d+)\.json$/);
      if (!match) {
        return currentHighest;
      }
      return Math.max(currentHighest, Number(match[1]));
    }, 0);
    return `TestSet-${String(highest + 1).padStart(4, "0")}.json`;
  } catch {
    return "TestSet-0001.json";
  }
}

async function getTestSetFileNameForPlan(
  sourcePlan: string,
  testSetsDir: string,
): Promise<string> {
  const match = sourcePlan.match(/^TestPlan-(\d+)\.md$/);
  if (match) {
    return `TestSet-${match[1]}.json`;
  }
  return getNextTestSetFileName(testSetsDir);
}

function buildTestSetPrompt(sourcePlan: string, planContent: string): string {
  return [
    "Read this Markdown test plan and derive a structured test set from it.",
    "Return valid JSON only. Do not wrap it in Markdown fences and do not include commentary.",
    "",
    "JSON shape:",
    "{",
    '  "cases": [',
    "    {",
    '      "id": "short-kebab-case-id",',
    '      "agent": "C-API or C-UI",',
    '      "label": "short human label",',
    '      "purpose": "why this test exists",',
    '      "steps": ["ordered step"],',
    '      "expected": "expected result",',
    '      "priority": "High, Medium, or Low",',
    '      "runnerType": "api, page, or manual",',
    '      "method": "GET or POST for api runnerType",',
    '      "path": "/api/path/ or /page-path for api/page runnerType",',
    '      "body": { "optional": "JSON body for api runnerType" },',
    '      "expectedStatus": 200,',
    '      "expectedText": "text expected in response or page"',
    "    }",
    "  ]",
    "}",
    "",
    "Rules:",
    "- Create 5 to 8 test cases.",
    "- Keep IDs stable, lowercase, and kebab-case.",
    "- Prefer executable api or page runnerType cases over manual cases.",
    "- Use runnerType api for HTTP checks and page for simple page-render checks.",
    "- Use only concrete app paths that exist in the source plan.",
    "- Use manual only when no reliable API or page-render assertion is possible.",
    "- Use the source plan agent when it is clear.",
    "",
    `Source plan file: ${sourcePlan}`,
    "",
    planContent,
  ].join("\n");
}

function tryRepairTruncatedCasesJson(text: string): JsonValue | null {
  if (!text || !text.includes('"cases"')) return null;
  const casesIdx = text.indexOf('"cases"');
  const arrayOpen = text.indexOf("[", casesIdx);
  if (arrayOpen < 0) return null;

  let depth = 0;
  let inString = false;
  let escape = false;
  const balancedEnds: number[] = [];
  for (let i = arrayOpen + 1; i < text.length; i += 1) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === "\\") {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        balancedEnds.push(i + 1);
      }
    } else if (ch === "]" && depth === 0) {
      // The array already closed cleanly; the JSON should have parsed already.
      return null;
    }
  }
  if (balancedEnds.length === 0) return null;
  const lastEnd = balancedEnds[balancedEnds.length - 1];
  const repaired = `${text.slice(0, lastEnd)}]}`;
  try {
    return JSON.parse(repaired) as JsonValue;
  } catch {
    return null;
  }
}

async function deriveTestCasesFromPlan(
  sourcePlan: string,
  planContent: string,
  model: string,
): Promise<JsonValue> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);
  try {
    const response = await fetch("http://127.0.0.1:11434/api/generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model,
        prompt: buildTestSetPrompt(sourcePlan, planContent),
        stream: false,
        format: "json",
        options: {
          temperature: 0.1,
          num_predict: 3000,
        },
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}: ${text}`);
    }

    const data = parseJson(text);
    if (!isObject(data) || typeof data.response !== "string") {
      throw new Error("Ollama did not return a test set.");
    }
    const rawResponse = data.response.trim();
    let derived = parseJson(rawResponse);
    if (derived === null) {
      derived = tryRepairTruncatedCasesJson(rawResponse);
    }
    const cases = extractDerivedCases(derived);
    if (!cases) {
      throw new Error("Ollama returned an invalid test set shape.");
    }
    return cases;
  } finally {
    clearTimeout(timeout);
  }
}

async function saveTestSet(
  repoRoot: string,
  derivedPlan: DerivedTestPlan,
): Promise<{ fileName: string; relativePath: string; caseFolder: string; caseFiles: string[] }> {
  const createdAt = new Date();
  const testSetsDir = resolve(repoRoot, "testSets");
  const fileName = await getTestSetFileNameForPlan(derivedPlan.sourcePlan, testSetsDir);
  const testSetPath = resolve(testSetsDir, fileName);
  const caseFolderName = basename(fileName, ".json");
  const caseFolderPath = resolve(testSetsDir, caseFolderName);
  const cases = Array.isArray(derivedPlan.cases) ? derivedPlan.cases : [];
  const testSet = {
    createdAt: createdAt.toISOString(),
    environment: derivedPlan.environment,
    sourcePlans: [derivedPlan.sourcePlan],
    plans: [derivedPlan],
  };

  await mkdir(testSetsDir, { recursive: true });
  await mkdir(caseFolderPath, { recursive: true });
  await writeFile(testSetPath, JSON.stringify(testSet, null, 2), "utf8");

  const caseFiles = await Promise.all(
    cases.map(async (testCase, index) => {
      const fallbackId = `test-case-${String(index + 1).padStart(2, "0")}`;
      const caseId = sanitizeFilePart(readCaseField(testCase, "id")) || fallbackId;
      const caseFileName = `${String(index + 1).padStart(2, "0")}-${caseId}.json`;
      const casePath = resolve(caseFolderPath, caseFileName);
      await writeFile(
        casePath,
        JSON.stringify(
          {
            testSet: fileName,
            sourcePlan: derivedPlan.sourcePlan,
            agent: derivedPlan.agent,
            environment: derivedPlan.environment,
            model: derivedPlan.model,
            case: testCase,
          },
          null,
          2,
        ),
        "utf8",
      );
      return caseFileName;
    }),
  );

  return {
    fileName,
    relativePath: relative(repoRoot, testSetPath),
    caseFolder: relative(repoRoot, caseFolderPath),
    caseFiles,
  };
}

function serializeJob(job: ConversionJob) {
  return {
    jobId: job.id,
    status: job.status,
    files: job.files,
    totalFiles: job.totalFiles,
    completedFiles: job.completedFiles,
    currentFile: job.currentFile,
    message: job.message,
    detail: job.detail,
    testSets: job.testSets,
    fileName: job.testSets.length === 1 ? job.testSets[0]?.fileName : undefined,
    path: job.testSets.length === 1 ? job.testSets[0]?.path : undefined,
    sourcePlans: job.files,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function updateJob(job: ConversionJob, updates: Partial<ConversionJob>) {
  Object.assign(job, updates, { updatedAt: new Date().toISOString() });
}

async function runConversionJob(job: ConversionJob) {
  const repoRoot = resolve(process.cwd(), "..");
  const startedAt = Date.now();

  void logEvent({
    event: "test_set_job_start",
    jobId: job.id,
    detail: `${job.totalFiles} files: ${job.files.join(", ")}`,
  });

  try {
    updateJob(job, {
      status: "running",
      message: `Converting ${job.totalFiles} selected test plan${
        job.totalFiles === 1 ? "" : "s"
      }...`,
    });

    for (const fileName of job.files) {
      updateJob(job, {
        currentFile: fileName,
        message: `Converting ${fileName} (${job.completedFiles + 1} of ${job.totalFiles})...`,
      });

      const planPath = resolve(repoRoot, "testCases", fileName);
      const planContent = await readFile(planPath, "utf8");
      const agent = readMarkdownField(planContent, "Agent") || inferAgentFromFileName(fileName);
      const environment = readMarkdownField(planContent, "Environment") || "local";
      const model = await normalizeModel(readMarkdownField(planContent, "Model"));
      const cases = await deriveTestCasesFromPlan(fileName, planContent, model);
      const derivedPlan = {
        sourcePlan: fileName,
        agent,
        environment,
        model,
        cases,
      };
      const testSet = await saveTestSet(repoRoot, derivedPlan);

      updateJob(job, {
        completedFiles: job.completedFiles + 1,
        testSets: [
          ...job.testSets,
          {
            sourcePlan: fileName,
            fileName: testSet.fileName,
            path: testSet.relativePath,
            caseFolder: testSet.caseFolder,
            caseFiles: testSet.caseFiles,
          },
        ],
      });
      void logEvent({
        event: "test_set_file_converted",
        jobId: job.id,
        detail: `${fileName} -> ${testSet.fileName} (${testSet.caseFiles.length} cases)`,
      });
    }

    updateJob(job, {
      status: "completed",
      currentFile: "",
      message:
        job.testSets.length > 1
          ? `Created ${job.testSets.length} test sets and separate test case folders in testSets/.`
          : `Created test set ${job.testSets[0]?.fileName || ""} and separate test case files in ${
              job.testSets[0]?.caseFolder || "testSets/"
            }.`,
    });
    void logEvent({
      event: "test_set_job_completed",
      jobId: job.id,
      status: "completed",
      durationMs: Date.now() - startedAt,
      detail: `${job.testSets.length} test sets`,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Could not create test set.";
    updateJob(job, {
      status: "failed",
      detail,
      message: "Could not create test set.",
    });
    void logEvent({
      event: "test_set_job_failed",
      level: "error",
      jobId: job.id,
      status: "failed",
      durationMs: Date.now() - startedAt,
      detail,
    });
  }
}

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test set generation is local-only. Open the app from http://localhost:3002 to use it.",
      },
      { status: 403 },
    );
  }

  const jobId = request.nextUrl.searchParams.get("jobId") || "";
  const job = conversionJobs.get(jobId);
  if (!job) {
    return NextResponse.json({ detail: "Conversion job not found." }, { status: 404 });
  }

  return NextResponse.json(serializeJob(job));
}

export async function POST(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test set generation is local-only. Open the app from http://localhost:3002 to use it.",
      },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { files?: unknown }
    | null;
  const files = Array.isArray(body?.files)
    ? body.files.filter((fileName): fileName is string => typeof fileName === "string")
    : [];
  const uniqueFiles = [...new Set(files)].filter((fileName) =>
    TEST_PLAN_FILE_PATTERN.test(fileName),
  );

  if (uniqueFiles.length === 0) {
    return NextResponse.json({ detail: "Select at least one test plan." }, { status: 400 });
  }

  const now = new Date().toISOString();
  const job: ConversionJob = {
    id: `conversion-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    status: "queued",
    files: uniqueFiles,
    totalFiles: uniqueFiles.length,
    completedFiles: 0,
    currentFile: "",
    message: "Conversion queued.",
    detail: "",
    testSets: [],
    createdAt: now,
    updatedAt: now,
  };

  conversionJobs.set(job.id, job);
  void runConversionJob(job);

  return NextResponse.json(serializeJob(job), { status: 202 });
}
