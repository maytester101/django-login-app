import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { ocRunsAbs } from "../../../../../lib/openclaw-runner";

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

const SUMMARY_PATTERN = /^round-\d+-summary\.md$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  const { name } = await params;
  if (!SUMMARY_PATTERN.test(name)) {
    return NextResponse.json({ detail: "Invalid summary name." }, { status: 400 });
  }
  const runsDir = ocRunsAbs();
  const filePath = join(runsDir, name);
  const resolvedPath = resolve(filePath);
  if (!resolvedPath.startsWith(runsDir + "/")) {
    return NextResponse.json({ detail: "Path traversal blocked." }, { status: 400 });
  }
  try {
    const content = await readFile(resolvedPath, "utf8");
    return NextResponse.json({ name, content });
  } catch {
    return NextResponse.json({ detail: "Summary not found." }, { status: 404 });
  }
}
