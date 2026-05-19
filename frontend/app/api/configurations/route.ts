import { NextRequest, NextResponse } from "next/server";

import {
  configFilePath,
  parseAppConfig,
  readConfigText,
  writeConfigText,
} from "../../../lib/app-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Configurations are local-only. Open the app from http://localhost:3002 to view them.",
      },
      { status: 403 },
    );
  }

  const text = await readConfigText();
  return NextResponse.json({
    text,
    config: parseAppConfig(text),
    path: configFilePath(),
  });
}

export async function PUT(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json(
      {
        detail:
          "Configurations can only be edited locally. Open the app from http://localhost:3002.",
      },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { detail: "Request body must be JSON with a 'text' field." },
      { status: 400 },
    );
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { detail: "Request body must be a JSON object." },
      { status: 400 },
    );
  }
  const text = (body as Record<string, unknown>).text;
  if (typeof text !== "string") {
    return NextResponse.json(
      { detail: "Request body must include a 'text' string field." },
      { status: 400 },
    );
  }

  const result = await writeConfigText(text);
  if (!result.ok) {
    return NextResponse.json({ detail: result.detail }, { status: 400 });
  }

  return NextResponse.json({
    text: result.text,
    config: result.config,
    path: configFilePath(),
  });
}
