import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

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

function findingsPath(): string {
  return resolve(process.cwd(), "..", "qa", "findings.md");
}

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }

  const path = findingsPath();
  try {
    const [content, fileStat] = await Promise.all([readFile(path, "utf8"), stat(path)]);
    return NextResponse.json({
      path: "qa/findings.md",
      content,
      mtime: fileStat.mtimeMs,
      size: fileStat.size,
    });
  } catch {
    return NextResponse.json({ detail: "qa/findings.md was not found." }, { status: 404 });
  }
}
