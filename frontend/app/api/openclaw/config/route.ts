import { NextRequest, NextResponse } from "next/server";

import {
  fetchInstalledOllamaModelNames,
  openClawConfigPath,
  parseOpenClawConfig,
  readOpenClawConfigText,
  writeOpenClawConfigText,
  writeOpenClawModels,
} from "../../../../lib/openclaw-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isLocalRequest(request: NextRequest): boolean {
  if (process.env.VERCEL) return false;
  const host = request.headers.get("host") || "";
  return (
    host.startsWith("localhost:") ||
    host.startsWith("127.0.0.1:") ||
    host.startsWith("[::1]:")
  );
}

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw config is local-only." }, { status: 403 });
  }
  try {
    const text = await readOpenClawConfigText();
    const config = parseOpenClawConfig(text);
    const ollama = await fetchInstalledOllamaModelNames(config.ollamaUrl);
    return NextResponse.json({
      text,
      config,
      path: openClawConfigPath(),
      installedModels: ollama.models,
      ollamaOk: ollama.ok,
      ollamaDetail: ollama.detail,
    });
  } catch (exc) {
    const detail = exc instanceof Error ? exc.message : String(exc);
    return NextResponse.json({ detail }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw config is local-only." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Request body must be JSON." }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ detail: "Request body must be a JSON object." }, { status: 400 });
  }

  const record = body as Record<string, unknown>;

  if (record.models && typeof record.models === "object" && !Array.isArray(record.models)) {
    const models: Record<string, string> = {};
    for (const [key, value] of Object.entries(record.models)) {
      if (typeof value !== "string") {
        return NextResponse.json(
          { detail: `models.${key} must be a string.` },
          { status: 400 },
        );
      }
      models[key] = value;
    }
    const result = await writeOpenClawModels(models);
    if (!result.ok) {
      return NextResponse.json({ detail: result.detail }, { status: 400 });
    }
    const ollama = await fetchInstalledOllamaModelNames(result.config.ollamaUrl);
    return NextResponse.json({
      text: result.text,
      config: result.config,
      path: openClawConfigPath(),
      installedModels: ollama.models,
      ollamaOk: ollama.ok,
      ollamaDetail: ollama.detail,
    });
  }

  if (typeof record.text === "string") {
    const result = await writeOpenClawConfigText(record.text);
    if (!result.ok) {
      return NextResponse.json({ detail: result.detail }, { status: 400 });
    }
    const ollama = await fetchInstalledOllamaModelNames(result.config.ollamaUrl);
    return NextResponse.json({
      text: result.text,
      config: result.config,
      path: openClawConfigPath(),
      installedModels: ollama.models,
      ollamaOk: ollama.ok,
      ollamaDetail: ollama.detail,
    });
  }

  return NextResponse.json(
    { detail: 'Body must include "models" (object) or "text" (full JSON string).' },
    { status: 400 },
  );
}
