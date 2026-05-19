import { NextRequest, NextResponse } from "next/server";

import {
  cancelActive,
  getJob,
  readLogTail,
} from "../../../../../lib/openclaw-runner";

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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  const { jobId } = await params;
  const job = await getJob(jobId);
  if (!job) {
    return NextResponse.json({ detail: "Job not found." }, { status: 404 });
  }
  const log = await readLogTail(job.logFile);
  return NextResponse.json({ job, log });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }
  const { jobId } = await params;
  const job = await getJob(jobId);
  if (!job) {
    return NextResponse.json({ detail: "Job not found." }, { status: 404 });
  }
  if (job.status !== "running") {
    return NextResponse.json({ detail: "Job is not running." }, { status: 409 });
  }
  await cancelActive();
  return NextResponse.json({ ok: true });
}
