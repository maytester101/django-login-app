import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, relative, resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LOCAL_MODEL_OPTIONS = new Set(["qwen2.5:14b", "gpt-oss:20b"]);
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

function normalizeModel(model: string): string {
  return LOCAL_MODEL_OPTIONS.has(model) ? model : "qwen2.5:14b";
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
    '      "priority": "High, Medium, or Low"',
    "    }",
    "  ]",
    "}",
    "",
    "Rules:",
    "- Create 5 to 8 test cases.",
    "- Keep IDs stable, lowercase, and kebab-case.",
    "- Prefer test cases that can later be converted into deterministic API or UI checks.",
    "- Use the source plan agent when it is clear.",
    "",
    `Source plan file: ${sourcePlan}`,
    "",
    planContent,
  ].join("\n");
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
          num_predict: 1200,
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
    const derived = parseJson(data.response.trim());
    if (!isObject(derived) || !Array.isArray(derived.cases)) {
      throw new Error("Ollama returned an invalid test set shape.");
    }
    return derived.cases;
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

  const repoRoot = resolve(process.cwd(), "..");
  const testSets: Array<{
    sourcePlan: string;
    fileName: string;
    path: string;
    caseFolder: string;
    caseFiles: string[];
  }> = [];

  for (const fileName of uniqueFiles) {
    const planPath = resolve(repoRoot, "testCases", fileName);
    const planContent = await readFile(planPath, "utf8");
    const agent = readMarkdownField(planContent, "Agent") || inferAgentFromFileName(fileName);
    const environment = readMarkdownField(planContent, "Environment") || "local";
    const model = normalizeModel(readMarkdownField(planContent, "Model"));
    const cases = await deriveTestCasesFromPlan(fileName, planContent, model);
    const derivedPlan = {
      sourcePlan: fileName,
      agent,
      environment,
      model,
      cases,
    };
    const testSet = await saveTestSet(repoRoot, derivedPlan);
    testSets.push({
      sourcePlan: fileName,
      fileName: testSet.fileName,
      path: testSet.relativePath,
      caseFolder: testSet.caseFolder,
      caseFiles: testSet.caseFiles,
    });
  }

  return NextResponse.json({
    fileName: testSets.length === 1 ? testSets[0]?.fileName : undefined,
    path: testSets.length === 1 ? testSets[0]?.path : undefined,
    sourcePlans: uniqueFiles,
    testSets,
  });
}
