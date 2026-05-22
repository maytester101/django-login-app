import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { getLocalModels } from "../../../../lib/app-config";
import { logEvent } from "../../../../lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_AGENTS = new Set(["C-API", "C-UI"]);
const MAX_PARALLEL_TEST_CASE_JOBS = 2;
const MAX_QUEUED_TEST_CASE_JOBS = 6;
const TEST_CASE_JOBS_FILE = ".test-case-jobs.json";
const TEST_CASE_FILE_PATTERN =
  /^(?:TestPlan-\d+|(?:TestPlan-|Suite-)?(?:C-(API|UI)-)?local-[a-zA-Z0-9_-]+-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2})\.md$/;

const DEFAULT_AGENT_CONFIGS: Record<string, AgentConfig> = {
  "C-API": {
    name: "C-API",
    model: "qwen2.5:14b",
    role: "api-tester",
  },
  "C-UI": {
    name: "C-UI",
    model: "gpt-oss:20b",
    role: "ui-tester",
  },
};

type AgentPage = {
  path: string;
  name: string;
};

type AgentConfig = {
  name: string;
  model: string;
  role: string;
  scope?: string[];
  pages?: AgentPage[];
};

type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

type TestCaseJobStatus = "queued" | "running" | "completed" | "failed";

type TestCaseJob = {
  id: string;
  agent: string;
  model: string;
  status: TestCaseJobStatus;
  message: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  fileName?: string;
};

const activeJobIds = new Set<string>();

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

function getValidTestPlanFile(request: NextRequest): string | null {
  const fileName = request.nextUrl.searchParams.get("file") || "";
  return TEST_CASE_FILE_PATTERN.test(fileName) ? fileName : null;
}

async function getNextTestPlanFileName(testCasesDir: string): Promise<string> {
  try {
    const entries = await readdir(testCasesDir);
    const highest = entries.reduce((currentHighest, entry) => {
      const match = entry.match(/^TestPlan-(\d+)\.md$/);
      if (!match) {
        return currentHighest;
      }
      return Math.max(currentHighest, Number(match[1]));
    }, 0);
    return `TestPlan-${String(highest + 1).padStart(4, "0")}.md`;
  } catch {
    return "TestPlan-0001.md";
  }
}

async function loadAgentConfig(repoRoot: string, agent: string): Promise<AgentConfig> {
  const agentBasePath = resolve(repoRoot, "qa", "agents", agent);
  try {
    const configText = await readFile(`${agentBasePath}.json`, "utf8");
    return JSON.parse(configText) as AgentConfig;
  } catch {
    return DEFAULT_AGENT_CONFIGS[agent];
  }
}

function buildTestCasePrompt(agent: string, config: AgentConfig): string {
  const scope = config.scope?.length ? config.scope.join(", ") : "login app testing";
  const pages = config.pages?.length
    ? config.pages.map((page) => `${page.path} (${page.name})`).join(", ")
    : "/, /register, /attempts";
  return [
    `You are ${agent}, a ${config.role} for a Django and Next.js login application.`,
    "Create suggested new test cases only. Do not execute tests and do not suggest code changes.",
    "The app has a Next.js frontend and Django JSON API for registration, login, logout, current user, CSRF, login attempts, and user charts.",
    "Focus on useful new cases for local testing that a QA engineer could later convert into executable checks.",
    "",
    "Local targets:",
    "- Web: http://localhost:3002",
    "- API: http://127.0.0.1:8000",
    `Pages to cover: ${pages}`,
    `Testing scope: ${scope}`,
    "",
    "Return Markdown with 5 to 8 test cases. For each test case include:",
    "- Title",
    "- Purpose",
    "- Steps",
    "- Expected result",
    "- Priority: High, Medium, or Low",
  ].join("\n");
}

async function generateSuggestedTestCases(agent: string, config: AgentConfig): Promise<string> {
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
        model: config.model,
        prompt: buildTestCasePrompt(agent, config),
        stream: false,
        options: {
          temperature: 0.2,
          num_predict: 900,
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
    if (!isObject(data) || typeof data.response !== "string" || !data.response.trim()) {
      throw new Error("Ollama did not return a generated test plan.");
    }
    return data.response.trim();
  } finally {
    clearTimeout(timeout);
  }
}

async function saveGeneratedTestCases(
  repoRoot: string,
  agent: string,
  model: string,
  content: string,
) {
  const createdAt = new Date();
  const testCasesDir = resolve(repoRoot, "testCases");
  const fileName = await getNextTestPlanFileName(testCasesDir);
  const testCasesPath = resolve(testCasesDir, fileName);
  const testCases = [
    `# Suggested test plan for ${agent}`,
    "",
    `Agent: ${agent}`,
    "Environment: local",
    `Model: ${model}`,
    `Created: ${createdAt.toISOString()}`,
    "",
    content,
    "",
  ].join("\n");

  await mkdir(testCasesDir, { recursive: true });
  await writeFile(testCasesPath, testCases, "utf8");
  return {
    fileName,
    relativePath: relative(repoRoot, testCasesPath),
  };
}

async function readJobs(repoRoot: string): Promise<TestCaseJob[]> {
  const testCasesDir = resolve(repoRoot, "testCases");
  const jobsPath = resolve(testCasesDir, TEST_CASE_JOBS_FILE);

  try {
    const text = await readFile(jobsPath, "utf8");
    const parsed = JSON.parse(text) as TestCaseJob[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (job) =>
        typeof job.id === "string" &&
        ALLOWED_AGENTS.has(job.agent) &&
        typeof job.model === "string" &&
        job.model.length > 0 &&
        ["queued", "running", "completed", "failed"].includes(job.status),
    );
  } catch {
    return [];
  }
}

async function writeJobs(repoRoot: string, jobs: TestCaseJob[]): Promise<void> {
  const testCasesDir = resolve(repoRoot, "testCases");
  const jobsPath = resolve(testCasesDir, TEST_CASE_JOBS_FILE);
  await mkdir(testCasesDir, { recursive: true });
  await writeFile(jobsPath, JSON.stringify(jobs, null, 2), "utf8");
}

async function updateJob(
  repoRoot: string,
  jobId: string,
  updates: Partial<TestCaseJob>,
): Promise<TestCaseJob | null> {
  const jobs = await readJobs(repoRoot);
  let updatedJob: TestCaseJob | null = null;
  const updatedJobs = jobs.map((job) => {
    if (job.id !== jobId) {
      return job;
    }
    updatedJob = { ...job, ...updates };
    return updatedJob;
  });
  await writeJobs(repoRoot, updatedJobs);
  return updatedJob;
}

async function processJob(repoRoot: string, job: TestCaseJob): Promise<void> {
  const startedAt = Date.now();
  void logEvent({
    event: "test_plan_job_start",
    jobId: job.id,
    agent: job.agent,
    detail: `model=${job.model}`,
  });
  try {
    const baseConfig = await loadAgentConfig(repoRoot, job.agent);
    const config = { ...baseConfig, model: job.model };
    const generatedTestCases = await generateSuggestedTestCases(job.agent, config);
    const testCases = await saveGeneratedTestCases(
      repoRoot,
      job.agent,
      job.model,
      generatedTestCases,
    );
    await updateJob(repoRoot, job.id, {
      status: "completed",
      fileName: testCases.fileName,
      finishedAt: new Date().toISOString(),
      message: `Created ${testCases.fileName}.`,
    });
    void logEvent({
      event: "test_plan_job_completed",
      jobId: job.id,
      agent: job.agent,
      status: "completed",
      durationMs: Date.now() - startedAt,
      detail: testCases.fileName,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Could not create the test plan.";
    await updateJob(repoRoot, job.id, {
      status: "failed",
      finishedAt: new Date().toISOString(),
      message: detail,
    });
    void logEvent({
      event: "test_plan_job_failed",
      level: "error",
      jobId: job.id,
      agent: job.agent,
      status: "failed",
      durationMs: Date.now() - startedAt,
      detail,
    });
  } finally {
    activeJobIds.delete(job.id);
    await startQueuedJobs(repoRoot);
  }
}

async function startQueuedJobs(repoRoot: string): Promise<void> {
  let jobs = await readJobs(repoRoot);

  const staleRunningIds = jobs
    .filter((job) => job.status === "running" && !activeJobIds.has(job.id))
    .map((job) => job.id);
  if (staleRunningIds.length > 0) {
    jobs = jobs.map((job) =>
      staleRunningIds.includes(job.id)
        ? { ...job, status: "queued", message: "Queued after server restart." }
        : job,
    );
    await writeJobs(repoRoot, jobs);
  }

  for (const job of jobs) {
    if (activeJobIds.size >= MAX_PARALLEL_TEST_CASE_JOBS) {
      return;
    }
    if (job.status !== "queued") {
      continue;
    }

    activeJobIds.add(job.id);
    const runningJob = await updateJob(repoRoot, job.id, {
      status: "running",
      startedAt: new Date().toISOString(),
      message: `Creating test plan with ${job.model}...`,
    });
    if (runningJob) {
      void processJob(repoRoot, runningJob);
    }
  }
}

export async function POST(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test plan generation is local-only. Open the app from http://localhost:3002 to use it.",
      },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { agent?: string; model?: string }
    | null;
  const agent = body?.agent;
  const model = typeof body?.model === "string" ? body.model.trim() : "";

  if (!agent || !ALLOWED_AGENTS.has(agent)) {
    return NextResponse.json({ detail: "Unknown testing agent." }, { status: 400 });
  }
  const allowedLocalModels = await getLocalModels();
  if (!model || !allowedLocalModels.includes(model)) {
    return NextResponse.json(
      {
        detail: `Unknown local AI model. Configure allowed models in config.json (current: ${allowedLocalModels.join(
          ", ",
        )}).`,
      },
      { status: 400 },
    );
  }

  const repoRoot = resolve(process.cwd(), "..");
  const job: TestCaseJob = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    agent,
    model,
    status: "queued",
    message: "Waiting to start...",
    createdAt: new Date().toISOString(),
  };
  const jobs = await readJobs(repoRoot);
  const queuedJobs = jobs.filter((item) => item.status === "queued");
  if (queuedJobs.length >= MAX_QUEUED_TEST_CASE_JOBS) {
    return NextResponse.json(
      { detail: "Test plan queue is full. Wait for a queued job to start." },
      { status: 429 },
    );
  }

  await writeJobs(repoRoot, [...jobs, job]);
  await startQueuedJobs(repoRoot);
  const updatedJob = (await readJobs(repoRoot)).find((item) => item.id === job.id) || job;

  return NextResponse.json({ job: updatedJob }, { status: 202 });
}

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test plan downloads are local-only. Open the app from http://localhost:3002 to use them.",
      },
      { status: 403 },
    );
  }

  const repoRoot = resolve(process.cwd(), "..");
  const fileName = request.nextUrl.searchParams.get("file") || "";
  if (!fileName) {
    await startQueuedJobs(repoRoot);
    return NextResponse.json({ jobs: await readJobs(repoRoot) });
  }

  if (!TEST_CASE_FILE_PATTERN.test(fileName)) {
    return NextResponse.json({ detail: "Unknown test plan file." }, { status: 400 });
  }

  const testCasesPath = resolve(repoRoot, "testCases", fileName);

  try {
    const testCases = await readFile(testCasesPath, "utf8");
    return new NextResponse(testCases, {
      headers: {
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Content-Type": "text/markdown; charset=utf-8",
      },
    });
  } catch {
    return NextResponse.json({ detail: "Test plan file was not found." }, { status: 404 });
  }
}

export async function PATCH(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test plan archive actions are local-only. Open the app from http://localhost:3002 to use them.",
      },
      { status: 403 },
    );
  }

  const repoRoot = resolve(process.cwd(), "..");
  const fileName = getValidTestPlanFile(request);
  if (!fileName) {
    return NextResponse.json({ detail: "Unknown test plan file." }, { status: 400 });
  }

  const testCasesDir = resolve(repoRoot, "testCases");
  const archiveDir = resolve(testCasesDir, "archive");
  const currentPath = resolve(testCasesDir, fileName);
  const archivePath = resolve(archiveDir, fileName);

  try {
    await mkdir(archiveDir, { recursive: true });
    await rename(currentPath, archivePath);
    return NextResponse.json({ archived: true, fileName });
  } catch {
    return NextResponse.json({ detail: "Test plan file was not found." }, { status: 404 });
  }
}

export async function DELETE(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Test plan delete actions are local-only. Open the app from http://localhost:3002 to use them.",
      },
      { status: 403 },
    );
  }

  const repoRoot = resolve(process.cwd(), "..");
  const fileName = getValidTestPlanFile(request);
  if (!fileName) {
    return NextResponse.json({ detail: "Unknown test plan file." }, { status: 400 });
  }

  const testCasesPath = resolve(repoRoot, "testCases", fileName);

  try {
    await unlink(testCasesPath);
    return NextResponse.json({ deleted: true, fileName });
  } catch {
    return NextResponse.json({ detail: "Test plan file was not found." }, { status: 404 });
  }
}
