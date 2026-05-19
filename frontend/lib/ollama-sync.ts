import { readAppConfig, writeConfigText } from "./app-config";

const OLLAMA_TAGS_URL = "http://127.0.0.1:11434/api/tags";
const FETCH_TIMEOUT_MS = 1500;

export type OllamaSyncResult = {
  ok: boolean;
  added: string[];
  total: number;
  detail?: string;
};

async function fetchInstalledOllamaModels(): Promise<string[] | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const response = await fetch(OLLAMA_TAGS_URL, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (!response.ok) return null;
    const data = (await response.json()) as { models?: unknown };
    if (!Array.isArray(data.models)) return null;
    const names: string[] = [];
    for (const entry of data.models) {
      if (!entry || typeof entry !== "object") continue;
      const name = (entry as { name?: unknown }).name;
      if (typeof name === "string" && name.trim().length > 0) {
        names.push(name.trim());
      }
    }
    return names;
  } catch {
    return null;
  }
}

/**
 * Append any Ollama-installed models that are not yet listed in config.json.
 * Never removes entries (so users can keep aspirational/uninstalled tags).
 * No-ops cleanly when Ollama is not reachable.
 */
export async function syncOllamaModels(): Promise<OllamaSyncResult> {
  const installed = await fetchInstalledOllamaModels();
  if (!installed) {
    return {
      ok: false,
      added: [],
      total: 0,
      detail: "Ollama is not reachable at 127.0.0.1:11434.",
    };
  }

  const config = await readAppConfig();
  const known = new Set(config.localModels);
  const toAdd = installed.filter((name) => !known.has(name));
  if (toAdd.length === 0) {
    return { ok: true, added: [], total: config.localModels.length };
  }

  const merged = { ...config, localModels: [...config.localModels, ...toAdd] };
  const text = `${JSON.stringify(merged, null, 2)}\n`;
  const result = await writeConfigText(text);
  if (!result.ok) {
    return { ok: false, added: [], total: config.localModels.length, detail: result.detail };
  }
  return { ok: true, added: toAdd, total: result.config.localModels.length };
}
