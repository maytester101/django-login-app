import { ALL_PHASES, detectNextRound, getActiveJob, listJobs } from "../../lib/openclaw-runner";
import OpenClawRunnerClient from "./OpenClawRunnerClient";

export const metadata = {
  title: "OpenClaw Runner - django-login-app",
  description: "Run an OpenClaw QA round (local Ollama harness).",
};

export const dynamic = "force-dynamic";

export default async function OpenClawPage() {
  const [active, history, nextRound] = await Promise.all([
    getActiveJob(),
    listJobs(),
    detectNextRound(),
  ]);

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>OpenClaw Runner</h1>
        </div>
        <p className="findings-subtitle">
          Local Ollama QA harness. Each round drafts a charter, runs the five specialists
          serially against the running Django + Next.js + Ollama stack, synthesises
          findings into <code>qa/findings.md</code>, and writes a round summary.
          Scripts live in <code>qa/openclaw/scripts/</code>.
        </p>
      </header>

      <main className="findings-main">
        <OpenClawRunnerClient
          initialActive={active}
          initialHistory={history}
          initialNextRound={nextRound}
          allPhases={ALL_PHASES}
        />
      </main>
    </div>
  );
}
