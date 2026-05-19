import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

export type AppConfig = {
  localModels: string[];
};

const DEFAULT_CONFIG: AppConfig = {
  localModels: ["qwen2.5:14b", "gpt-oss:20b"],
};

function repoRoot(): string {
  return resolve(process.cwd(), "..");
}

export function configFilePath(): string {
  return resolve(repoRoot(), "config.json");
}

function normalizeStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (trimmed) result.push(trimmed);
  }
  return result;
}

export function parseAppConfig(text: string): AppConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
  if (!parsed || typeof parsed !== "object") {
    return { ...DEFAULT_CONFIG };
  }
  const candidate = parsed as Record<string, unknown>;
  const localModels = normalizeStringArray(candidate.localModels);
  return {
    localModels:
      localModels && localModels.length > 0 ? localModels : [...DEFAULT_CONFIG.localModels],
  };
}

export async function readConfigText(): Promise<string> {
  try {
    return await readFile(configFilePath(), "utf8");
  } catch {
    return `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`;
  }
}

export async function readAppConfig(): Promise<AppConfig> {
  const text = await readConfigText();
  return parseAppConfig(text);
}

export async function getLocalModels(): Promise<string[]> {
  return (await readAppConfig()).localModels;
}

export type WriteResult =
  | { ok: true; text: string; config: AppConfig }
  | { ok: false; detail: string };

export async function writeConfigText(rawText: string): Promise<WriteResult> {
  const text = (rawText ?? "").trim();
  if (!text) {
    return { ok: false, detail: "Configuration file cannot be empty." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      detail: `Configuration is not valid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, detail: "Configuration must be a JSON object." };
  }
  const candidate = parsed as Record<string, unknown>;
  const localModels = normalizeStringArray(candidate.localModels);
  if (!localModels || localModels.length === 0) {
    return {
      ok: false,
      detail: "Configuration must include a non-empty 'localModels' array of strings.",
    };
  }

  const config: AppConfig = { ...DEFAULT_CONFIG, ...candidate, localModels };
  const formatted = `${JSON.stringify(config, null, 2)}\n`;
  try {
    await writeFile(configFilePath(), formatted, "utf8");
  } catch (error) {
    return {
      ok: false,
      detail: `Could not write configuration file: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
  return { ok: true, text: formatted, config };
}
