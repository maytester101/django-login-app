import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { resolve } from "node:path";

const MAX_LOG_BYTES = 1_000_000;

function repoRoot(): string {
  return resolve(process.cwd(), "..");
}

function logsDir(): string {
  return resolve(repoRoot(), "logs");
}

function logFilePath(): string {
  return resolve(logsDir(), "test-runner.log");
}

async function rotateIfNeeded(filePath: string): Promise<void> {
  try {
    const info = await stat(filePath);
    if (info.size > MAX_LOG_BYTES) {
      await rename(filePath, `${filePath}.1`).catch(() => {});
    }
  } catch {
    // File does not exist yet; nothing to rotate.
  }
}

export type LogFields = {
  level?: "info" | "warn" | "error";
  event: string;
  runId?: string;
  jobId?: string;
  agent?: string;
  target?: string;
  testCase?: string;
  status?: string;
  durationMs?: number;
  detail?: string;
  [key: string]: unknown;
};

export async function logEvent(fields: LogFields): Promise<void> {
  if (process.env.VERCEL) {
    return;
  }
  const { level = "info", ...rest } = fields;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    ...rest,
  };
  const line = `${JSON.stringify(entry)}\n`;
  try {
    await mkdir(logsDir(), { recursive: true });
    const filePath = logFilePath();
    await rotateIfNeeded(filePath);
    await appendFile(filePath, line, "utf8");
  } catch {
    // Logging must never break the request path.
  }
}

export function logEventSync(fields: LogFields): void {
  void logEvent(fields);
}
