"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type AgentName = "C-API" | "C-UI";
type TargetEnvironment = "local" | "production";

const AGENTS: AgentName[] = ["C-API", "C-UI"];
const LOCAL_MODELS = ["qwen2.5:14b", "gpt-oss:20b"];
const DEFAULT_LOCAL_MODELS: Record<AgentName, string> = {
  "C-API": "qwen2.5:14b",
  "C-UI": "gpt-oss:20b",
};

type RunResult = {
  saved: boolean;
};

type TestCaseJobStatus = "queued" | "running" | "completed" | "failed";

type TestCaseJob = {
  id: string;
  agent: AgentName;
  model: string;
  status: TestCaseJobStatus;
  message: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  fileName?: string;
};

export default function TestingDashboardPage() {
  const [visibleTarget, setVisibleTarget] = useState<TargetEnvironment | null>(null);
  const [runningAgent, setRunningAgent] = useState<{
    agent: AgentName;
    target: TargetEnvironment;
  } | null>(null);
  const [testCaseAgent, setTestCaseAgent] = useState<AgentName>("C-API");
  const [testCaseModel, setTestCaseModel] = useState(DEFAULT_LOCAL_MODELS["C-API"]);
  const [testCaseJobs, setTestCaseJobs] = useState<TestCaseJob[]>([]);
  const [selectedAgents, setSelectedAgents] = useState<
    Record<TargetEnvironment, AgentName[]>
  >({
    local: [],
    production: [],
  });
  const [agentStatus, setAgentStatus] = useState<Record<TargetEnvironment, string>>({
    local: "",
    production: "",
  });
  useEffect(() => {
    const hostname = window.location.hostname;
    const target =
      hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
        ? "local"
        : "production";
    setVisibleTarget(
      target,
    );

    if (target !== "local") {
      return;
    }

    void refreshTestCaseJobs();
    const interval = window.setInterval(() => {
      void refreshTestCaseJobs();
    }, 2500);
    return () => window.clearInterval(interval);
  }, []);

  function toggleAgent(target: TargetEnvironment, agent: AgentName) {
    setSelectedAgents((current) =>
      current[target].includes(agent)
        ? {
            ...current,
            [target]: current[target].filter((selectedAgent) => selectedAgent !== agent),
          }
        : {
            ...current,
            [target]: [...current[target], agent],
          },
    );
  }

  function setStatus(target: TargetEnvironment, status: string) {
    setAgentStatus((current) => ({ ...current, [target]: status }));
  }

  function selectTestCaseAgent(agent: AgentName) {
    setTestCaseAgent(agent);
    setTestCaseModel(DEFAULT_LOCAL_MODELS[agent]);
  }

  async function runAgent(agent: AgentName, target: TargetEnvironment): Promise<RunResult> {
    setRunningAgent({ agent, target });
    setStatus(target, `Running ${agent} on ${target}...`);

    try {
      const response = await fetch("/api/agents/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent, target }),
      });
      const data = (await response.json()) as {
        completed?: boolean;
        detail?: string;
        reportUrl?: string;
      };
      if (data.reportUrl || data.completed) {
        return { saved: true };
      }
      setStatus(target, data.detail || `${agent} completed, but no report was generated.`);
      return { saved: false };
    } catch {
      setStatus(target, `Could not start ${agent}.`);
      return { saved: false };
    } finally {
      setRunningAgent(null);
    }
  }

  async function refreshTestCaseJobs() {
    try {
      const response = await fetch("/api/agents/test-cases", { cache: "no-store" });
      const data = (await response.json()) as {
        jobs?: TestCaseJob[];
      };
      if (response.ok && Array.isArray(data.jobs)) {
        setTestCaseJobs(data.jobs);
      }
    } catch {
      // Keep the last known list visible if polling fails.
    }
  }

  async function createTestCases() {
    try {
      const response = await fetch("/api/agents/test-cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent: testCaseAgent, model: testCaseModel }),
      });
      const data = (await response.json()) as {
        detail?: string;
        job?: TestCaseJob;
      };
      if (response.ok && data.job) {
        setTestCaseJobs((current) => [...current, data.job as TestCaseJob]);
      } else {
        const failedJob: TestCaseJob = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          agent: testCaseAgent,
          model: testCaseModel,
          status: "failed",
          message: data.detail || "Could not enqueue test case creation.",
          createdAt: new Date().toISOString(),
        };
        setTestCaseJobs((current) => [...current, failedJob]);
      }
      await refreshTestCaseJobs();
    } catch {
      const failedJob: TestCaseJob = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        agent: testCaseAgent,
        model: testCaseModel,
        status: "failed",
        message: "Could not enqueue test case creation.",
        createdAt: new Date().toISOString(),
      };
      setTestCaseJobs((current) => [...current, failedJob]);
    }
  }

  function visibleTestCaseJobs() {
    const activeJobs = testCaseJobs.filter(
      (job) => job.status === "queued" || job.status === "running",
    );
    const completedJobs = testCaseJobs
      .filter((job) => job.status === "completed")
      .slice(-4);
    return [...activeJobs, ...completedJobs];
  }

  async function runSelectedAgents(target: TargetEnvironment) {
    const agents = selectedAgents[target];
    if (agents.length === 0) {
      setStatus(target, "Select at least one testing agent.");
      return;
    }

    let savedReports = 0;
    for (const agent of agents) {
      const result = await runAgent(agent, target);
      if (result.saved) {
        savedReports += 1;
      } else {
        return;
      }
    }

    setStatus(
      target,
      target === "local"
        ? `${savedReports} local testing report${
            savedReports === 1 ? "" : "s"
          } saved. Open Testing reports to download reports.`
        : `${savedReports} production test${
            savedReports === 1 ? "" : "s"
          } completed.`,
    );
  }

  function renderTestingCard(target: TargetEnvironment) {
    const title = target === "local" ? "Testing on local" : "Testing on production";
    const selected = selectedAgents[target];
    const isRunningTarget = runningAgent?.target === target;

    return (
      <section className="card testing-card" aria-labelledby={`testing-${target}-title`}>
        <h2 id={`testing-${target}-title`}>{title}</h2>
        <p className="subtitle">Select AI agents for testing and click Run.</p>

        <div className="testing-options" aria-label={`Select ${target} testing agents`}>
          {AGENTS.map((agent) => (
            <div className="testing-option" key={`${target}-${agent}`}>
              <label className="testing-agent-toggle">
                <input
                  type="checkbox"
                  checked={selected.includes(agent)}
                  onChange={() => toggleAgent(target, agent)}
                  disabled={runningAgent !== null}
                />
                <span>
                  {agent === "C-API"
                    ? "API testing agent C-API"
                    : "UI testing agent C-UI"}
                </span>
              </label>
            </div>
          ))}
        </div>
        <button
          className="btn-primary testing-run-button"
          type="button"
          onClick={() => runSelectedAgents(target)}
          disabled={runningAgent !== null || selected.length === 0}
        >
          {isRunningTarget && runningAgent ? `Running ${runningAgent.agent}...` : "Run"}
        </button>
        {agentStatus[target] ? (
          <p className="agent-run-status" aria-live="polite">
            {agentStatus[target]}
          </p>
        ) : null}
        <p className="findings-link">
          <Link href="/testing-reports">View testing reports →</Link>
        </p>
      </section>
    );
  }

  function renderTestCaseCard() {
    const displayedJobs = visibleTestCaseJobs();
    const queuedJobCount = testCaseJobs.filter((job) => job.status === "queued").length;
    const queueIsFull = queuedJobCount >= 6;

    return (
      <section className="card testing-card" aria-labelledby="test-case-title">
        <h2 id="test-case-title">Create test cases</h2>
        <p className="subtitle">Select an agent and local AI model to create new test cases.</p>

        <label className="testing-model-select testing-field">
          <span>Testing agent</span>
          <select
            value={testCaseAgent}
            onChange={(event) => selectTestCaseAgent(event.target.value as AgentName)}
          >
            {AGENTS.map((agent) => (
              <option key={agent} value={agent}>
                {agent === "C-API" ? "API testing agent C-API" : "UI testing agent C-UI"}
              </option>
            ))}
          </select>
        </label>

        <label className="testing-model-select testing-field">
          <span>Local AI model</span>
          <select
            value={testCaseModel}
            onChange={(event) => setTestCaseModel(event.target.value)}
          >
            {LOCAL_MODELS.map((model) => (
              <option key={model} value={model}>
                {model}
              </option>
            ))}
          </select>
        </label>

        <button
          className="btn-primary testing-run-button"
          type="button"
          onClick={createTestCases}
          disabled={queueIsFull}
        >
          {queueIsFull ? "Queue full" : "Create test cases"}
        </button>

        {displayedJobs.length > 0 ? (
          <ul className="test-case-process-list" aria-live="polite">
            {displayedJobs.map((job) => (
              <li className={`test-case-process test-case-process-${job.status}`} key={job.id}>
                <span className="test-case-process-status">{job.status}</span>
                <span>
                  {job.agent} · {job.model}: {job.message}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="findings-link">
          <Link href="/test-cases">View Test Cases →</Link>
        </p>
      </section>
    );
  }

  return (
    <div className="centered-page">
      <main className="home-stack">
        {visibleTarget ? renderTestingCard(visibleTarget) : null}
        {visibleTarget === "local" ? renderTestCaseCard() : null}

        <Link className="back-link" href="/">
          Back to sign in
        </Link>
      </main>
    </div>
  );
}
