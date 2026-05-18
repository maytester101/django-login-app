"use client";

import { useEffect, useState } from "react";

type AgentName = "C-API" | "C-UI";
type TestPlanJobStatus = "queued" | "running" | "completed" | "failed";

type TestPlanJob = {
  id: string;
  agent: AgentName;
  model: string;
  status: TestPlanJobStatus;
  message: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  fileName?: string;
};

const AGENTS: AgentName[] = ["C-API", "C-UI"];
const LOCAL_MODELS = ["qwen2.5:14b", "gpt-oss:20b"];
const DEFAULT_LOCAL_MODELS: Record<AgentName, string> = {
  "C-API": "qwen2.5:14b",
  "C-UI": "gpt-oss:20b",
};
const COMPLETED_JOB_VISIBLE_MS = 10000;

export default function TestPlanCreator() {
  const [agent, setAgent] = useState<AgentName>("C-API");
  const [model, setModel] = useState(DEFAULT_LOCAL_MODELS["C-API"]);
  const [jobs, setJobs] = useState<TestPlanJob[]>([]);

  useEffect(() => {
    void refreshJobs();
    const interval = window.setInterval(() => {
      void refreshJobs();
    }, 2500);
    return () => window.clearInterval(interval);
  }, []);

  function selectAgent(nextAgent: AgentName) {
    setAgent(nextAgent);
    setModel(DEFAULT_LOCAL_MODELS[nextAgent]);
  }

  async function refreshJobs() {
    try {
      const response = await fetch("/api/agents/test-cases", { cache: "no-store" });
      const data = (await response.json()) as {
        jobs?: TestPlanJob[];
      };
      if (response.ok && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
      }
    } catch {
      // Keep the last known jobs visible if polling fails.
    }
  }

  async function createTestPlan() {
    try {
      const response = await fetch("/api/agents/test-cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agent, model }),
      });
      const data = (await response.json()) as {
        detail?: string;
        job?: TestPlanJob;
      };
      if (response.ok && data.job) {
        setJobs((current) => [...current, data.job as TestPlanJob]);
      } else {
        setJobs((current) => [
          ...current,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            agent,
            model,
            status: "failed",
            message: data.detail || "Could not enqueue test plan creation.",
            createdAt: new Date().toISOString(),
          },
        ]);
      }
      await refreshJobs();
    } catch {
      setJobs((current) => [
        ...current,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          agent,
          model,
          status: "failed",
          message: "Could not enqueue test plan creation.",
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  }

  function visibleJobs() {
    const activeJobs = jobs.filter(
      (job) => job.status === "queued" || job.status === "running",
    );
    const now = Date.now();
    const completedJobs = jobs.filter((job) => {
      if (job.status !== "completed" || !job.finishedAt) {
        return false;
      }
      return now - new Date(job.finishedAt).getTime() <= COMPLETED_JOB_VISIBLE_MS;
    });
    return [...activeJobs, ...completedJobs];
  }

  const displayedJobs = visibleJobs();
  const queuedJobCount = jobs.filter((job) => job.status === "queued").length;
  const queueIsFull = queuedJobCount >= 6;

  return (
    <section className="card testing-card test-case-creator-card" aria-labelledby="test-plan-title">
      <h2 id="test-plan-title">Create test plans</h2>
      <p className="subtitle">Select an agent and local AI model to create a new test plan.</p>

      <label className="testing-model-select testing-field">
        <span>Testing agent</span>
        <select
          value={agent}
          onChange={(event) => selectAgent(event.target.value as AgentName)}
        >
          {AGENTS.map((item) => (
            <option key={item} value={item}>
              {item === "C-API" ? "API testing agent C-API" : "UI testing agent C-UI"}
            </option>
          ))}
        </select>
      </label>

      <label className="testing-model-select testing-field">
        <span>Local AI model</span>
        <select value={model} onChange={(event) => setModel(event.target.value)}>
          {LOCAL_MODELS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>

      <button
        className="btn-primary testing-run-button"
        type="button"
        onClick={createTestPlan}
        disabled={queueIsFull}
      >
        {queueIsFull ? "Queue full" : "Create"}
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
    </section>
  );
}
