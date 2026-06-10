import { execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, type WriteStream } from "node:fs";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

export type PhaseId =
  | "doctor"
  | "preflight"
  | "reset-fixtures"
  | "draft-plan"
  | "specialist:api-tester"
  | "specialist:security-tester"
  | "specialist:ui-tester"
  | "specialist:data-tester"
  | "specialist:exploratory-tester"
  | "specialist:charts-tester"
  | "synthesize"
  | "round-summary"
  | "cleanup";

export type PhaseStatus = "pending" | "running" | "completed" | "failed" | "skipped";

export type PhaseRun = {
  id: PhaseId;
  label: string;
  status: PhaseStatus;
  exitCode: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  message?: string;
};

export type JobStatus = "queued" | "running" | "completed" | "failed";

export type RunnerJob = {
  id: string;
  round: number;
  status: JobStatus;
  phases: PhaseRun[];
  logFile: string;
  logRelPath: string;
  planFile: string | null;
  summaryFile: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
};

export const ALL_PHASES: { id: PhaseId; label: string; defaultOn: boolean }[] = [
  { id: "doctor", label: "doctor.sh", defaultOn: true },
  { id: "preflight", label: "preflight.sh", defaultOn: true },
  { id: "reset-fixtures", label: "reset-fixtures.sh (clear oc_*)", defaultOn: true },
  { id: "draft-plan", label: "draft-plan.py (manager model)", defaultOn: true },
  { id: "specialist:api-tester", label: "run-specialist api-tester", defaultOn: true },
  { id: "specialist:security-tester", label: "run-specialist security-tester", defaultOn: true },
  { id: "specialist:ui-tester", label: "run-specialist ui-tester", defaultOn: true },
  { id: "specialist:data-tester", label: "run-specialist data-tester", defaultOn: true },
  { id: "specialist:exploratory-tester", label: "run-specialist exploratory-tester", defaultOn: true },
  { id: "specialist:charts-tester", label: "run-specialist charts-tester", defaultOn: true },
  { id: "synthesize", label: "synthesize.py (refresh qa/findings.md)", defaultOn: true },
  { id: "round-summary", label: "round-summary.py", defaultOn: true },
  { id: "cleanup", label: "cleanup.sh (prune old logs)", defaultOn: false },
];

function repoRoot(): string {
  return resolve(process.cwd(), "..");
}

function resolvePythonCmd(): string {
  const root = repoRoot();
  const venvWin = resolve(root, ".venv", "Scripts", "python.exe");
  const venvUnix = resolve(root, ".venv", "bin", "python");
  if (process.platform === "win32" && existsSync(venvWin)) {
    return venvWin;
  }
  if (existsSync(venvUnix)) {
    return venvUnix;
  }
  return process.platform === "win32" ? "python" : "python3";
}

function gitBashCandidates(): string[] {
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const localAppData = process.env.LOCALAPPDATA || "";
  const userProfile = process.env.USERPROFILE || "";
  return [
    process.env.BASH_PATH,
    process.env.OPENCLAW_BASH,
    join(programFiles, "Git", "bin", "bash.exe"),
    join(programFiles, "Git", "usr", "bin", "bash.exe"),
    join(programFilesX86, "Git", "bin", "bash.exe"),
    join(localAppData, "Programs", "Git", "bin", "bash.exe"),
    join(userProfile, "scoop", "apps", "git", "current", "bin", "bash.exe"),
  ].filter((value): value is string => Boolean(value && value.trim()));
}

function findWindowsBash(): string | null {
  for (const candidate of gitBashCandidates()) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  try {
    const output = execFileSync("where.exe", ["bash"], {
      encoding: "utf8",
      windowsHide: true,
    });
    const first = output
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean);
    if (first && existsSync(first)) {
      return first;
    }
  } catch {
    // where.exe returns non-zero when bash is not on PATH.
  }
  return null;
}

function bashAvailable(): boolean {
  if (process.platform !== "win32") {
    return true;
  }
  return findWindowsBash() !== null;
}

function resolveBashCmd(): string {
  if (process.platform !== "win32") {
    return "bash";
  }
  const bash = findWindowsBash();
  if (!bash) {
    throw new Error(
      "bash was not found. Install Git for Windows (https://git-scm.com/download/win) " +
        "or set BASH_PATH to the full path of bash.exe before starting Next.js.",
    );
  }
  return bash;
}

function shellPhase(
  bashRel: string,
  pyRel: string,
  python: string,
): { cmd: string; args: string[] } {
  if (process.platform === "win32" && !bashAvailable()) {
    return { cmd: python, args: [pyRel] };
  }
  return { cmd: resolveBashCmd(), args: [bashRel] };
}

function runnerEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (process.platform !== "win32") {
    return env;
  }
  const programFiles = process.env.ProgramFiles || "C:\\Program Files";
  const programFilesX86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const pathDirs = [
    join(programFiles, "Git", "bin"),
    join(programFiles, "Git", "usr", "bin"),
    join(programFilesX86, "Git", "bin"),
    join(process.env.LOCALAPPDATA || "", "Programs", "Git", "bin"),
  ].filter((dir) => existsSync(dir));
  if (pathDirs.length > 0) {
    env.PATH = [...pathDirs, env.PATH || ""].join(";");
  }
  return env;
}

function ocRunsDir(): string {
  return resolve(repoRoot(), "qa", "openclaw", "runs");
}

function ocPlansDir(): string {
  return resolve(repoRoot(), "qa", "openclaw", "plans");
}

function ocScriptsDir(): string {
  return resolve(repoRoot(), "qa", "openclaw", "scripts");
}

function jobsHistoryFile(): string {
  return join(ocRunsDir(), ".runner-jobs.json");
}

let activeJob: RunnerJob | null = null;
let activeAbort: AbortController | null = null;

function paddedRound(round: number): string {
  return String(round).padStart(3, "0");
}

function timestampStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function readHistory(): Promise<RunnerJob[]> {
  try {
    const raw = await readFile(jobsHistoryFile(), "utf8");
    const parsed = JSON.parse(raw) as RunnerJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeHistory(jobs: RunnerJob[]): Promise<void> {
  await mkdir(ocRunsDir(), { recursive: true });
  const trimmed = jobs.slice(0, 50);
  await writeFile(jobsHistoryFile(), JSON.stringify(trimmed, null, 2), "utf8");
}

async function persistJob(job: RunnerJob): Promise<void> {
  const history = await readHistory();
  const idx = history.findIndex((entry) => entry.id === job.id);
  if (idx >= 0) {
    history[idx] = job;
  } else {
    history.unshift(job);
  }
  await writeHistory(history);
}

export async function detectNextRound(): Promise<number> {
  try {
    const entries = await readdir(ocPlansDir());
    let max = 0;
    for (const entry of entries) {
      const match = entry.match(/^PLAN-(\d+)-/);
      if (match) {
        max = Math.max(max, Number(match[1]));
      }
    }
    return max + 1;
  } catch {
    return 1;
  }
}

async function discoverPlanFile(round: number): Promise<string | null> {
  try {
    const entries = await readdir(ocPlansDir());
    const padded = paddedRound(round);
    const match = entries.find((entry) => entry.startsWith(`PLAN-${padded}-`));
    return match ?? null;
  } catch {
    return null;
  }
}

function specCommandFor(
  phaseId: PhaseId,
  round: number,
  planFile: string | null,
): { cmd: string; args: string[] } | { skip: true; reason: string } {
  const python = resolvePythonCmd();
  switch (phaseId) {
    case "doctor":
      return shellPhase("qa/openclaw/scripts/doctor.sh", "qa/openclaw/scripts/doctor.py", python);
    case "preflight":
      return shellPhase(
        "qa/openclaw/scripts/preflight.sh",
        "qa/openclaw/scripts/preflight.py",
        python,
      );
    case "reset-fixtures":
      return shellPhase(
        "qa/openclaw/scripts/reset-fixtures.sh",
        "qa/openclaw/scripts/reset_fixtures.py",
        python,
      );
    case "draft-plan":
      return {
        cmd: python,
        args: ["qa/openclaw/scripts/draft-plan.py", "--round", String(round)],
      };
    case "synthesize":
      return { cmd: python, args: ["qa/openclaw/scripts/synthesize.py"] };
    case "round-summary":
      return { cmd: python, args: ["qa/openclaw/scripts/round-summary.py", String(round)] };
    case "cleanup":
      return shellPhase("qa/openclaw/scripts/cleanup.sh", "qa/openclaw/scripts/cleanup.py", python);
    default: {
      if (phaseId.startsWith("specialist:")) {
        const role = phaseId.slice("specialist:".length);
        const args = ["qa/openclaw/scripts/run-specialist.py", role];
        if (planFile) {
          const testSetName = `PLAN-${paddedRound(round)}.json`;
          args.push("--plan", `qa/openclaw/test-sets/${testSetName}`);
        }
        return { cmd: python, args };
      }
      return { skip: true, reason: `Unknown phase ${phaseId}` };
    }
  }
}

function runSpawned(
  cmd: string,
  args: string[],
  cwd: string,
  logStream: WriteStream,
  abort: AbortSignal,
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (abort.aborted) {
      resolvePromise({ code: 130, signal: null });
      return;
    }
    const child = spawn(cmd, args, {
      cwd,
      env: runnerEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const onAbort = () => {
      try {
        child.kill("SIGTERM");
      } catch {
      }
    };
    abort.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", (chunk: Buffer) => logStream.write(chunk));
    child.stderr?.on("data", (chunk: Buffer) => logStream.write(chunk));
    child.on("error", (err) => {
      abort.removeEventListener("abort", onAbort);
      if ("code" in err && err.code === "ENOENT") {
        rejectPromise(
          new Error(
            `Could not run ${cmd}. On Windows, install Git for Windows and set BASH_PATH ` +
              `to bash.exe if needed (for example C:\\Program Files\\Git\\bin\\bash.exe).`,
          ),
        );
        return;
      }
      rejectPromise(err);
    });
    child.on("close", (code, signal) => {
      abort.removeEventListener("abort", onAbort);
      resolvePromise({ code, signal });
    });
  });
}

async function runJob(job: RunnerJob, abort: AbortController): Promise<void> {
  const root = repoRoot();
  await mkdir(ocRunsDir(), { recursive: true });
  const logStream = createWriteStream(job.logFile, { flags: "a" });
  const header = (line: string) => logStream.write(`\n=== ${line} ===\n`);

  job.status = "running";
  job.startedAt = new Date().toISOString();
  await persistJob(job);

  let planFile: string | null = null;
  let lastSummaryFile: string | null = null;

  try {
    for (const phase of job.phases) {
      if (phase.status === "skipped") {
        continue;
      }
      if (abort.signal.aborted) {
        phase.status = "skipped";
        phase.message = "Aborted before start.";
        await persistJob(job);
        continue;
      }

      phase.status = "running";
      phase.startedAt = new Date().toISOString();
      await persistJob(job);

      const spec = specCommandFor(phase.id, job.round, planFile);
      if ("skip" in spec) {
        phase.status = "skipped";
        phase.message = spec.reason;
        phase.finishedAt = new Date().toISOString();
        header(`SKIP ${phase.id} — ${spec.reason}`);
        await persistJob(job);
        continue;
      }

      header(`START ${phase.id}: ${spec.cmd} ${spec.args.join(" ")}`);
      try {
        const result = await runSpawned(spec.cmd, spec.args, root, logStream, abort.signal);
        phase.exitCode = result.code;
        phase.finishedAt = new Date().toISOString();
        if (result.code === 0) {
          phase.status = "completed";
          header(`OK ${phase.id} exit=0`);
        } else {
          phase.status = "failed";
          phase.message = `Exit code ${result.code}${result.signal ? ` (signal ${result.signal})` : ""}`;
          header(`FAIL ${phase.id} exit=${result.code}`);
          await persistJob(job);
          throw new Error(`Phase ${phase.id} exited with ${result.code}`);
        }
      } catch (err) {
        if (phase.status === "running") {
          phase.status = "failed";
          phase.finishedAt = new Date().toISOString();
          phase.message = err instanceof Error ? err.message : String(err);
        }
        await persistJob(job);
        throw err;
      }

      if (phase.id === "draft-plan") {
        planFile = await discoverPlanFile(job.round);
        job.planFile = planFile;
        header(`PLAN file=${planFile ?? "(not found)"}`);
      }
      if (phase.id === "round-summary") {
        const summaryName = `round-${paddedRound(job.round)}-summary.md`;
        lastSummaryFile = summaryName;
        job.summaryFile = summaryName;
      }
      await persistJob(job);
    }

    job.status = "completed";
    job.finishedAt = new Date().toISOString();
    header(`ROUND ${paddedRound(job.round)} complete`);
  } catch (err) {
    job.status = "failed";
    job.finishedAt = new Date().toISOString();
    job.error = err instanceof Error ? err.message : String(err);
    header(`ROUND ${paddedRound(job.round)} failed: ${job.error}`);
  } finally {
    logStream.end();
    if (lastSummaryFile && !job.summaryFile) {
      job.summaryFile = lastSummaryFile;
    }
    await persistJob(job);
    if (activeJob && activeJob.id === job.id) {
      activeJob = null;
      activeAbort = null;
    }
  }
}

export async function startJob(input: {
  round: number;
  phaseIds: PhaseId[];
}): Promise<RunnerJob> {
  if (activeJob && activeJob.status === "running") {
    throw new Error("Another OpenClaw round is already running.");
  }

  const round = Math.max(1, Math.floor(input.round));
  const enabledSet = new Set<PhaseId>(input.phaseIds);
  const phases: PhaseRun[] = ALL_PHASES.filter((p) => enabledSet.has(p.id)).map((p) => ({
    id: p.id,
    label: p.label,
    status: "pending",
    exitCode: null,
    startedAt: null,
    finishedAt: null,
  }));

  if (phases.length === 0) {
    throw new Error("No phases selected.");
  }

  const stamp = timestampStamp();
  const id = `round-${paddedRound(round)}-${stamp}`;
  const logRelPath = `qa/openclaw/runs/${id}.log`;
  const logFile = resolve(repoRoot(), logRelPath);

  const existingPlan = await discoverPlanFile(round);

  const job: RunnerJob = {
    id,
    round,
    status: "queued",
    phases,
    logFile,
    logRelPath,
    planFile: existingPlan,
    summaryFile: null,
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    error: null,
  };

  activeJob = job;
  activeAbort = new AbortController();
  await persistJob(job);

  void runJob(job, activeAbort);

  return job;
}

export async function getActiveJob(): Promise<RunnerJob | null> {
  return activeJob;
}

export async function getJob(id: string): Promise<RunnerJob | null> {
  if (activeJob && activeJob.id === id) {
    return activeJob;
  }
  const history = await readHistory();
  return history.find((j) => j.id === id) ?? null;
}

export async function listJobs(): Promise<RunnerJob[]> {
  const history = await readHistory();
  return history;
}

export async function cancelActive(): Promise<RunnerJob | null> {
  if (!activeJob || activeJob.status !== "running" || !activeAbort) {
    return null;
  }
  activeAbort.abort();
  return activeJob;
}

export async function readLogTail(logFile: string, maxBytes = 64_000): Promise<string> {
  try {
    const st = await stat(logFile);
    if (st.size <= maxBytes) {
      return await readFile(logFile, "utf8");
    }
    const fd = await readFile(logFile);
    return fd.subarray(fd.length - maxBytes).toString("utf8");
  } catch {
    return "";
  }
}

export function ocRepoRoot(): string {
  return repoRoot();
}

export function ocRunsAbs(): string {
  return ocRunsDir();
}

export function ocPlansAbs(): string {
  return ocPlansDir();
}

export function ocScriptsAbs(): string {
  return ocScriptsDir();
}
