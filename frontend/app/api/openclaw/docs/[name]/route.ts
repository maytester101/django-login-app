import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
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

function docsDir(): string {
  return resolve(process.cwd(), "..", "qa", "openclaw", "docs");
}

const DOC_PATTERN = /^[A-Za-z0-9_.-]+\.md$/;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  const { name } = await params;
  if (!DOC_PATTERN.test(name) || name.includes("..")) {
    return NextResponse.json({ detail: "Invalid doc name." }, { status: 400 });
  }
  const dir = docsDir();
  const filePath = join(dir, name);
  const resolvedPath = resolve(filePath);
  if (!resolvedPath.startsWith(dir + "/")) {
    return NextResponse.json({ detail: "Path traversal blocked." }, { status: 400 });
  }
  try {
    const content = await readFile(resolvedPath, "utf8");
    return NextResponse.json({ name, content });
  } catch {
    return NextResponse.json({ detail: "Doc not found." }, { status: 404 });
  }
}
