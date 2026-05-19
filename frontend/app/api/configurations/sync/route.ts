import { NextRequest, NextResponse } from "next/server";

import { configFilePath, parseAppConfig, readConfigText } from "../../../../lib/app-config";
import { syncOllamaModels } from "../../../../lib/ollama-sync";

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

export async function POST(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      { detail: "Sync is local-only. Open the app from http://localhost:3002." },
      { status: 403 },
    );
  }

  const result = await syncOllamaModels();
  const text = await readConfigText();
  return NextResponse.json(
    {
      ok: result.ok,
      added: result.added,
      total: result.total,
      detail: result.detail,
      text,
      config: parseAppConfig(text),
      path: configFilePath(),
    },
    { status: result.ok ? 200 : 503 },
  );
}
