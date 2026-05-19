import { readdir, stat } from "node:fs/promises";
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

export async function GET(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  try {
    const dir = docsDir();
    const entries = await readdir(dir);
    const mds = entries.filter((n) => /\.md$/i.test(n));
    const enriched = await Promise.all(
      mds.map(async (name) => {
        try {
          const st = await stat(join(dir, name));
          return { name, mtime: st.mtimeMs, size: st.size };
        } catch {
          return null;
        }
      }),
    );
    const docs = enriched
      .filter((d): d is { name: string; mtime: number; size: number } => d !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ docs });
  } catch {
    return NextResponse.json({ docs: [] });
  }
}
