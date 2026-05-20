import { copyFile, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { OPENCLAW_MODEL_ROLES, type OpenClawModelRole } from "./openclaw-roles";

export { OPENCLAW_MODEL_ROLES, type OpenClawModelRole };

export type OpenClawConfig = {
  ollamaUrl: string;
  djangoUrl: string;
  nextUrl: string;
  usernamePrefix: string;
  models: Record<string, string>;
  options: Record<string, number>;
};

function repoRoot(): string {
  return resolve(process.cwd(), "..");
}

export function openClawConfigPath(): string {
  return resolve(repoRoot(), "qa", "openclaw", "config.local.json");
}

export function openClawConfigExamplePath(): string {
  return resolve(repoRoot(), "qa", "openclaw", "config.example.json");
}

async function ensureConfigFile(): Promise<void> {
  const path = openClawConfigPath();
  try {
    await readFile(path, "utf8");
  } catch {
    await copyFile(openClawConfigExamplePath(), path);
  }
}

export async function readOpenClawConfigText(): Promise<string> {
  await ensureConfigFile();
  return readFile(openClawConfigPath(), "utf8");
}

export function parseOpenClawConfig(text: string): OpenClawConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (exc) {
    throw new Error(`Invalid JSON: ${exc instanceof Error ? exc.message : String(exc)}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Config must be a JSON object.");
  }
  const obj = raw as Record<string, unknown>;
  const models = obj.models;
  if (!models || typeof models !== "object" || Array.isArray(models)) {
    throw new Error('Config must include a "models" object.');
  }
  const parsedModels: Record<string, string> = {};
  for (const [key, value] of Object.entries(models)) {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`models.${key} must be a non-empty string.`);
    }
    parsedModels[key] = value.trim();
  }
  for (const role of OPENCLAW_MODEL_ROLES) {
    if (!parsedModels[role.id]) {
      throw new Error(`models.${role.id} is required.`);
    }
  }
  const options = obj.options;
  const parsedOptions: Record<string, number> = {};
  if (options !== undefined) {
    if (typeof options !== "object" || options === null || Array.isArray(options)) {
      throw new Error('"options" must be an object.');
    }
    for (const [key, value] of Object.entries(options as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`options.${key} must be a number.`);
      }
      parsedOptions[key] = value;
    }
  }
  return {
    ollamaUrl:
      typeof obj.ollamaUrl === "string" && obj.ollamaUrl.trim()
        ? obj.ollamaUrl.trim()
        : "http://127.0.0.1:11434",
    djangoUrl:
      typeof obj.djangoUrl === "string" && obj.djangoUrl.trim()
        ? obj.djangoUrl.trim()
        : "http://127.0.0.1:8000",
    nextUrl:
      typeof obj.nextUrl === "string" && obj.nextUrl.trim()
        ? obj.nextUrl.trim()
        : "http://localhost:3002",
    usernamePrefix:
      typeof obj.usernamePrefix === "string" && obj.usernamePrefix.trim()
        ? obj.usernamePrefix.trim()
        : "oc_",
    models: parsedModels,
    options: parsedOptions,
  };
}

export async function readOpenClawConfig(): Promise<OpenClawConfig> {
  const text = await readOpenClawConfigText();
  return parseOpenClawConfig(text);
}

export async function writeOpenClawConfigText(
  text: string,
): Promise<{ ok: true; text: string; config: OpenClawConfig } | { ok: false; detail: string }> {
  try {
    const config = parseOpenClawConfig(text);
    const formatted = JSON.stringify(config, null, 2) + "\n";
    await writeFile(openClawConfigPath(), formatted, "utf8");
    return { ok: true, text: formatted, config };
  } catch (exc) {
    return {
      ok: false,
      detail: exc instanceof Error ? exc.message : String(exc),
    };
  }
}

export async function writeOpenClawModels(
  models: Record<string, string>,
): Promise<{ ok: true; text: string; config: OpenClawConfig } | { ok: false; detail: string }> {
  const currentText = await readOpenClawConfigText();
  let current: OpenClawConfig;
  try {
    current = parseOpenClawConfig(currentText);
  } catch (exc) {
    return {
      ok: false,
      detail: exc instanceof Error ? exc.message : String(exc),
    };
  }
  const merged = { ...current, models: { ...current.models, ...models } };
  for (const role of OPENCLAW_MODEL_ROLES) {
    const value = merged.models[role.id];
    if (typeof value !== "string" || !value.trim()) {
      return { ok: false, detail: `Model for ${role.id} is required.` };
    }
    merged.models[role.id] = value.trim();
  }
  const text = JSON.stringify(merged, null, 2) + "\n";
  return writeOpenClawConfigText(text);
}

export async function fetchInstalledOllamaModelNames(
  ollamaUrl = "http://127.0.0.1:11434",
): Promise<{ ok: boolean; models: string[]; detail?: string }> {
  const base = ollamaUrl.replace(/\/$/, "");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    const response = await fetch(`${base}/api/tags`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (!response.ok) {
      return { ok: false, models: [], detail: `Ollama returned HTTP ${response.status}.` };
    }
    const data = (await response.json()) as { models?: unknown };
    if (!Array.isArray(data.models)) {
      return { ok: false, models: [], detail: "Unexpected Ollama /api/tags response." };
    }
    const names: string[] = [];
    for (const entry of data.models) {
      if (!entry || typeof entry !== "object") continue;
      const name = (entry as { name?: unknown }).name;
      if (typeof name === "string" && name.trim()) {
        names.push(name.trim());
      }
    }
    names.sort((a, b) => a.localeCompare(b));
    return { ok: true, models: names };
  } catch {
    return { ok: false, models: [], detail: `Ollama is not reachable at ${base}.` };
  }
}
