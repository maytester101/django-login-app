import { NextRequest, NextResponse } from "next/server";

import {
  ALL_PHASES,
  detectNextRound,
  getActiveJob,
  listJobs,
  startJob,
  type PhaseId,
} from "../../../../lib/openclaw-runner";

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
  const [active, history, nextRound] = await Promise.all([
    getActiveJob(),
    listJobs(),
    detectNextRound(),
  ]);
  return NextResponse.json({
    active,
    history,
    nextRound,
    allPhases: ALL_PHASES,
  });
}

export async function POST(request: NextRequest) {
  if (!isLocalRequest(request)) {
    return NextResponse.json({ detail: "OpenClaw is local-only." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as
    | { round?: number; phases?: string[] }
    | null;
  const round = Number(body?.round);
  if (!Number.isFinite(round) || round < 1) {
    return NextResponse.json({ detail: "Invalid round number." }, { status: 400 });
  }
  const requestedPhases = Array.isArray(body?.phases) ? body!.phases! : [];
  const knownIds = new Set<string>(ALL_PHASES.map((p) => p.id));
  const phaseIds = requestedPhases.filter((id): id is PhaseId => knownIds.has(id));
  if (phaseIds.length === 0) {
    return NextResponse.json({ detail: "No valid phases selected." }, { status: 400 });
  }

  try {
    const job = await startJob({ round, phaseIds });
    return NextResponse.json({ job }, { status: 202 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ detail: message }, { status: 409 });
  }
}
