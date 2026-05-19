import { readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { ocPlansAbs, ocRunsAbs } from "../../../lib/openclaw-runner";
import OpenClawReportsClient from "./OpenClawReportsClient";

export const metadata = {
  title: "OpenClaw Reports - django-login-app",
  description: "Inspect OpenClaw round plans and summaries.",
};

export const dynamic = "force-dynamic";

type PlanEntry = { name: string; round: number | null; mtime: number };
type SummaryEntry = { name: string; round: number | null; mtime: number };

async function listPlans(): Promise<PlanEntry[]> {
  try {
    const plansDir = ocPlansAbs();
    const entries = await readdir(plansDir);
    const filtered = entries.filter((name) => /^PLAN-\d+.+\.md$/.test(name));
    const enriched = await Promise.all(
      filtered.map(async (name) => {
        try {
          const st = await stat(join(plansDir, name));
          const match = name.match(/^PLAN-(\d+)-/);
          return {
            name,
            round: match ? Number(match[1]) : null,
            mtime: st.mtimeMs,
          };
        } catch {
          return null;
        }
      }),
    );
    return enriched
      .filter((p): p is PlanEntry => p !== null)
      .sort((a, b) => (b.round ?? 0) - (a.round ?? 0));
  } catch {
    return [];
  }
}

async function listSummaries(): Promise<SummaryEntry[]> {
  try {
    const runsDir = ocRunsAbs();
    const entries = await readdir(runsDir);
    const filtered = entries.filter((name) => /^round-\d+-summary\.md$/.test(name));
    const enriched = await Promise.all(
      filtered.map(async (name) => {
        try {
          const st = await stat(join(runsDir, name));
          const match = name.match(/^round-(\d+)-/);
          return {
            name,
            round: match ? Number(match[1]) : null,
            mtime: st.mtimeMs,
          };
        } catch {
          return null;
        }
      }),
    );
    return enriched
      .filter((p): p is SummaryEntry => p !== null)
      .sort((a, b) => (b.round ?? 0) - (a.round ?? 0));
  } catch {
    return [];
  }
}

async function loadInitialContent(plans: PlanEntry[], summaries: SummaryEntry[]) {
  let initialPlan: { name: string; content: string } | null = null;
  let initialSummary: { name: string; content: string } | null = null;
  if (plans[0]) {
    try {
      const content = await readFile(join(ocPlansAbs(), plans[0].name), "utf8");
      initialPlan = { name: plans[0].name, content };
    } catch {}
  }
  if (summaries[0]) {
    try {
      const content = await readFile(join(ocRunsAbs(), summaries[0].name), "utf8");
      initialSummary = { name: summaries[0].name, content };
    } catch {}
  }
  return { initialPlan, initialSummary };
}

export default async function OpenClawReportsPage() {
  const [plans, summaries] = await Promise.all([listPlans(), listSummaries()]);
  const { initialPlan, initialSummary } = await loadInitialContent(plans, summaries);

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>OpenClaw Reports</h1>
        </div>
        <p className="findings-subtitle">
          Round charters drafted by the manager model live in{" "}
          <code>qa/openclaw/plans/</code>. Per-round summaries written by{" "}
          <code>round-summary.py</code> live in <code>qa/openclaw/runs/</code>.
        </p>
      </header>

      <main className="findings-main">
        <OpenClawReportsClient
          plans={plans}
          summaries={summaries}
          initialPlan={initialPlan}
          initialSummary={initialSummary}
        />
      </main>
    </div>
  );
}
