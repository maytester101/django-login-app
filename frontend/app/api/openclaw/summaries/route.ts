import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";

import { ocRunsAbs } from "../../../../lib/openclaw-runner";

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
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  const runsDir = ocRunsAbs();
  try {
    const entries = await readdir(runsDir);
    const summaryNames = entries.filter((name) => /^round-\d+-summary\.md$/.test(name));
    const enriched = await Promise.all(
      summaryNames.map(async (name) => {
        try {
          const st = await stat(join(runsDir, name));
          const match = name.match(/^round-(\d+)-/);
          return {
            name,
            round: match ? Number(match[1]) : null,
            mtime: st.mtimeMs,
            size: st.size,
          };
        } catch {
          return null;
        }
      }),
    );
    const summaries = enriched
      .filter((p): p is { name: string; round: number | null; mtime: number; size: number } => p !== null)
      .sort((a, b) => (b.round ?? 0) - (a.round ?? 0));
    return NextResponse.json({ summaries });
  } catch {
    return NextResponse.json({ summaries: [] });
  }
}
