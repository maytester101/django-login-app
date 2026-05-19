"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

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

type ConversionStatus = {
  jobId: string;
  status: "queued" | "running" | "completed" | "failed";
  message: string;
  detail?: string;
  testSets?: Array<{
    sourcePlan: string;
    fileName: string;
    path: string;
    caseFolder?: string;
    caseFiles?: string[];
  }>;
};

const AGENTS: AgentName[] = ["C-API", "C-UI"];
const FALLBACK_LOCAL_MODELS = ["qwen2.5:14b", "gpt-oss:20b"];
const COMPLETED_JOB_VISIBLE_MS = 10000;
const AUTO_CONVERT_JOB_STORAGE_KEY = "django-login-app:auto-convert-test-plan-job";
const AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY =
  "django-login-app:auto-convert-test-set-conversion-job";

function defaultModelForAgent(agentName: AgentName, models: string[]): string {
  if (models.length === 0) return FALLBACK_LOCAL_MODELS[0];
  if (agentName === "C-UI") {
    const ui = models.find((entry) => entry.toLowerCase().includes("gpt"));
    if (ui) return ui;
  }
  if (agentName === "C-API") {
    const api = models.find((entry) => entry.toLowerCase().includes("qwen"));
    if (api) return api;
  }
  return models[0];
}

type TestPlanCreatorProps = {
  localModels?: string[];
};

export default function TestPlanCreator({ localModels }: TestPlanCreatorProps = {}) {
  const router = useRouter();
  const availableModels =
    localModels && localModels.length > 0 ? localModels : FALLBACK_LOCAL_MODELS;
  const [agent, setAgent] = useState<AgentName>("C-API");
  const [model, setModel] = useState(defaultModelForAgent("C-API", availableModels));
  const [jobs, setJobs] = useState<TestPlanJob[]>([]);
  const [autoConvertJobId, setAutoConvertJobId] = useState("");
  const [autoConvertConversionJobId, setAutoConvertConversionJobId] = useState("");
  const [autoConvertMessage, setAutoConvertMessage] = useState("");
  const [autoConvertCompletedJob, setAutoConvertCompletedJob] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const seenCompletedJobIdsRef = useRef<Set<string>>(new Set());

  function selectAgent(nextAgent: AgentName) {
    setAgent(nextAgent);
    setModel(defaultModelForAgent(nextAgent, availableModels));
  }

  const refreshJobs = useCallback(async (): Promise<TestPlanJob[]> => {
    try {
      const response = await fetch("/api/agents/test-cases", { cache: "no-store" });
      const data = (await response.json()) as {
        jobs?: TestPlanJob[];
      };
      if (response.ok && Array.isArray(data.jobs)) {
        let sawNewCompletion = false;
        for (const job of data.jobs) {
          if (
            job.status === "completed" &&
            job.fileName &&
            !seenCompletedJobIdsRef.current.has(job.id)
          ) {
            seenCompletedJobIdsRef.current.add(job.id);
            sawNewCompletion = true;
          }
        }
        setJobs(data.jobs);
        if (sawNewCompletion) {
          router.refresh();
        }
        return data.jobs;
      }
    } catch {
      // Keep the last known jobs visible if polling fails.
    }
    return [];
  }, [router]);

  async function enqueueTestPlan(): Promise<TestPlanJob | null> {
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
        await refreshJobs();
        return data.job;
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
    await refreshJobs();
    return null;
  }

  async function createAndConvertTestPlan() {
    setAutoConvertCompletedJob(null);
    setAutoConvertMessage("Creating test plan...");
    const job = await enqueueTestPlan();
    if (!job) {
      setAutoConvertMessage("Could not enqueue test plan creation for conversion.");
      return;
    }
    window.localStorage.setItem(AUTO_CONVERT_JOB_STORAGE_KEY, job.id);
    setAutoConvertJobId(job.id);
  }

  const startConversionForFile = useCallback(
    async (fileName: string) => {
      if (autoConvertConversionJobId) {
        return;
      }
      setAutoConvertConversionJobId("starting");
      setAutoConvertMessage(`Converting ${fileName} to test cases...`);
      try {
        const response = await fetch("/api/agents/test-sets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ files: [fileName] }),
        });
        const data = (await response.json()) as ConversionStatus;
        if (!response.ok || !data.jobId) {
          window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
          setAutoConvertConversionJobId("");
          setAutoConvertMessage(data.detail || "Could not start conversion.");
          return;
        }
        window.localStorage.setItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY, data.jobId);
        setAutoConvertConversionJobId(data.jobId);
        setAutoConvertMessage(data.message || `Converting ${fileName} to test cases...`);
      } catch {
        window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
        setAutoConvertConversionJobId("");
        setAutoConvertMessage("Could not start conversion.");
      }
    },
    [autoConvertConversionJobId],
  );

  useEffect(() => {
    void refreshJobs();
    const interval = window.setInterval(() => {
      void refreshJobs();
    }, 2500);
    return () => window.clearInterval(interval);
  }, [refreshJobs]);

  useEffect(() => {
    const storedJobId = window.localStorage.getItem(AUTO_CONVERT_JOB_STORAGE_KEY);
    if (storedJobId) {
      setAutoConvertJobId(storedJobId);
      setAutoConvertMessage("Waiting for test plan creation before conversion...");
    }
    const storedConversionJobId = window.localStorage.getItem(
      AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY,
    );
    if (storedConversionJobId) {
      setAutoConvertConversionJobId(storedConversionJobId);
      setAutoConvertMessage("Checking test case conversion status...");
    }
  }, []);

  useEffect(() => {
    if (!autoConvertJobId) {
      return;
    }

    let cancelled = false;

    async function checkAutoConvertJob() {
      const latestJobs = await refreshJobs();
      if (cancelled) {
        return;
      }
      const job = latestJobs.find((item) => item.id === autoConvertJobId);
      if (!job) {
        return;
      }
      if (job.status === "failed") {
        window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
        setAutoConvertJobId("");
        setAutoConvertMessage(job.message || "Test plan creation failed before conversion.");
        return;
      }
      if (job.status !== "completed") {
        setAutoConvertMessage(job.message || "Waiting for test plan creation before conversion...");
        return;
      }
      if (autoConvertConversionJobId) {
        return;
      }
      if (!job.fileName) {
        window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
        setAutoConvertJobId("");
        setAutoConvertMessage("Test plan was created, but no file name was returned.");
        return;
      }
      await startConversionForFile(job.fileName);
    }

    void checkAutoConvertJob();
    const interval = window.setInterval(checkAutoConvertJob, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [autoConvertConversionJobId, autoConvertJobId, refreshJobs, startConversionForFile]);

  useEffect(() => {
    if (!autoConvertConversionJobId || autoConvertConversionJobId === "starting") {
      return;
    }

    let cancelled = false;

    async function checkConversionJob() {
      try {
        const response = await fetch(
          `/api/agents/test-sets?jobId=${encodeURIComponent(autoConvertConversionJobId)}`,
          { cache: "no-store" },
        );
        const data = (await response.json()) as ConversionStatus;
        if (cancelled) {
          return;
        }
        if (!response.ok) {
          window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
          window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
          setAutoConvertConversionJobId("");
          setAutoConvertJobId("");
          setAutoConvertMessage(data.detail || "Conversion status is no longer available.");
          return;
        }
        if (data.status === "failed") {
          window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
          window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
          setAutoConvertConversionJobId("");
          setAutoConvertJobId("");
          setAutoConvertMessage(data.detail || data.message || "Could not create test cases.");
          return;
        }
        if (data.status === "completed") {
          window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
          window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
          setAutoConvertCompletedJob({
            id: autoConvertJobId,
            message: data.message || "Created test plan and test cases.",
          });
          setAutoConvertConversionJobId("");
          setAutoConvertJobId("");
          setAutoConvertMessage("");
          window.dispatchEvent(
            new CustomEvent("test-set-conversion-completed", { detail: data }),
          );
          return;
        }
        setAutoConvertMessage(data.message || "Converting test plan to test cases...");
      } catch {
        if (!cancelled) {
          setAutoConvertMessage("Could not refresh conversion status.");
        }
      }
    }

    void checkConversionJob();
    const interval = window.setInterval(checkConversionJob, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [autoConvertConversionJobId, autoConvertJobId]);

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
    return [...activeJobs, ...completedJobs].map((job) => {
      if (autoConvertCompletedJob?.id === job.id) {
        return {
          ...job,
          status: "completed" as TestPlanJobStatus,
          message: autoConvertCompletedJob.message,
        };
      }
      if (job.id === autoConvertJobId && (job.status === "completed" || autoConvertConversionJobId)) {
        return {
          ...job,
          status: "running" as TestPlanJobStatus,
          message: autoConvertMessage || "Converting test plan to test cases...",
        };
      }
      return job;
    });
  }

  const displayedJobs = visibleJobs();
  const queuedJobCount = jobs.filter((job) => job.status === "queued").length;
  const queueIsFull = queuedJobCount >= 6;

  return (
    <section className="card testing-card test-case-creator-card" aria-labelledby="test-plan-title">
      <h2 id="test-plan-title">Create test plans & test cases</h2>
      <p className="subtitle">
        Select an agent and local AI model to create a new test plan and convert it to test cases.
      </p>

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
          {availableModels.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>

      <button
        className="btn-primary testing-run-button"
        type="button"
        onClick={createAndConvertTestPlan}
        disabled={
          queueIsFull || Boolean(autoConvertJobId) || Boolean(autoConvertConversionJobId)
        }
      >
        {autoConvertJobId || autoConvertConversionJobId
          ? "Create Test Plan & Test Cases running"
          : queueIsFull
            ? "Queue full"
            : "Create Test Plan & Test Cases"}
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
