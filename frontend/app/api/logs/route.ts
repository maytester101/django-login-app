import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_LOGS: Record<string, string> = {
  "test-runner": "test-runner.log",
  "django-app": "django-app.log",
};

const MAX_RESPONSE_LINES = 2000;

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
          "Application logs are local-only. Open the app from http://localhost:3002 to view them.",
      },
      { status: 403 },
    );
  }

  const logKey = (request.nextUrl.searchParams.get("file") || "test-runner").toLowerCase();
  const fileName = ALLOWED_LOGS[logKey];
  if (!fileName) {
    return NextResponse.json({ detail: "Unknown log file." }, { status: 400 });
  }

  const repoRoot = resolve(process.cwd(), "..");
  const logPath = resolve(repoRoot, "logs", fileName);

  let content = "";
  let size = 0;
  try {
    const info = await stat(logPath);
    size = info.size;
    content = await readFile(logPath, "utf8");
  } catch {
    return new NextResponse(`No entries logged yet for ${fileName}.\n`, {
      headers: {
        "Content-Disposition": `inline; filename="${fileName}"`,
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  const filter = request.nextUrl.searchParams.get("filter") || "";
  const lines = content.split("\n").filter((line) => line.trim().length > 0);
  const filtered = filter
    ? lines.filter((line) => line.includes(filter))
    : lines;
  const limited = filtered.slice(-MAX_RESPONSE_LINES);
  const body = [
    `# ${fileName} (${size} bytes, showing ${limited.length} of ${filtered.length} lines${
      filter ? `, filter="${filter}"` : ""
    })`,
    "",
    ...limited,
    "",
  ].join("\n");

  return new NextResponse(body, {
    headers: {
      "Content-Disposition": `inline; filename="${fileName}"`,
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
