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
  files?: string[];
  totalFiles?: number;
  completedFiles?: number;
  currentFile?: string;
  testSets?: Array<{
    sourcePlan: string;
    fileName: string;
    path: string;
    caseFolder?: string;
    caseFiles?: string[];
  }>;
};

type PipelineStepStatus = "pending" | "active" | "completed" | "failed";

type PipelineStep = {
  id: "create-plan" | "convert-test-set" | "finish";
  label: string;
  status: PipelineStepStatus;
  detail: string;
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
  const [conversionStatus, setConversionStatus] = useState<ConversionStatus | null>(null);
  const [pipelineActive, setPipelineActive] = useState(false);
  const [pipelineFinished, setPipelineFinished] = useState(false);
  const [pipelineFailed, setPipelineFailed] = useState(false);
  const [autoConvertCompletedJob, setAutoConvertCompletedJob] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const seenCompletedJobIdsRef = useRef<Set<string>>(new Set());

  const pipelineRunning =
    pipelineActive &&
    !pipelineFinished &&
    !pipelineFailed &&
    (Boolean(autoConvertJobId) || Boolean(autoConvertConversionJobId));

  function buildPipelineSteps(): PipelineStep[] {
    const planJob = autoConvertJobId
      ? jobs.find((item) => item.id === autoConvertJobId)
      : undefined;

    let createPlanStatus: PipelineStepStatus = "pending";
    let createPlanDetail = "Waiting to start.";
    if (planJob?.status === "failed") {
      createPlanStatus = "failed";
      createPlanDetail = planJob.message || "Test plan creation failed.";
    } else if (
      planJob?.status === "completed" ||
      autoConvertConversionJobId ||
      pipelineFinished
    ) {
      createPlanStatus = "completed";
      createPlanDetail =
        planJob?.fileName && planJob.status === "completed"
          ? `Created ${planJob.fileName}.`
          : planJob?.message || autoConvertMessage || "Test plan created.";
    } else if (autoConvertJobId || pipelineActive) {
      createPlanStatus = "active";
      createPlanDetail =
        planJob?.message ||
        autoConvertMessage ||
        (planJob?.status === "queued" ? "Queued for test plan creation." : "Creating test plan...");
    }

    let convertStatus: PipelineStepStatus = "pending";
    let convertDetail = "Starts after the test plan is saved.";
    if (pipelineFailed && conversionStatus?.status === "failed") {
      convertStatus = "failed";
      convertDetail =
        conversionStatus.detail || conversionStatus.message || "Test set conversion failed.";
    } else if (pipelineFinished || conversionStatus?.status === "completed") {
      convertStatus = "completed";
      convertDetail =
        conversionStatus?.message ||
        autoConvertCompletedJob?.message ||
        "Test set and test case files are ready.";
    } else if (autoConvertConversionJobId && autoConvertConversionJobId !== "starting") {
      convertStatus = "active";
      const progress =
        conversionStatus?.totalFiles && conversionStatus.totalFiles > 0
          ? ` (${conversionStatus.completedFiles ?? 0} of ${conversionStatus.totalFiles})`
          : "";
      const currentFile = conversionStatus?.currentFile
        ? ` — ${conversionStatus.currentFile}`
        : "";
      convertDetail =
        conversionStatus?.message ||
        autoConvertMessage ||
        `Converting test plan to test set${progress}${currentFile}`;
    } else if (createPlanStatus === "completed") {
      convertStatus = "active";
      convertDetail = autoConvertMessage || "Starting test set conversion...";
    }

    let finishStatus: PipelineStepStatus = "pending";
    let finishDetail = "Available when conversion finishes.";
    if (pipelineFinished) {
      finishStatus = "completed";
      finishDetail =
        autoConvertCompletedJob?.message || "Test plan and test cases are ready.";
    } else if (pipelineFailed) {
      finishStatus = "failed";
      finishDetail = "Pipeline stopped before completion.";
    }

    return [
      { id: "create-plan", label: "Create test plan", status: createPlanStatus, detail: createPlanDetail },
      {
        id: "convert-test-set",
        label: "Convert to test set",
        status: convertStatus,
        detail: convertDetail,
      },
      { id: "finish", label: "Complete", status: finishStatus, detail: finishDetail },
    ];
  }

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
    setConversionStatus(null);
    setPipelineActive(true);
    setPipelineFinished(false);
    setPipelineFailed(false);
    setAutoConvertMessage("Step 1 of 3: Creating test plan...");
    const job = await enqueueTestPlan();
    if (!job) {
      setPipelineFailed(true);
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
      setAutoConvertMessage(`Step 2 of 3: Converting ${fileName} to test set...`);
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
          setPipelineFailed(true);
          setAutoConvertMessage(data.detail || "Could not start conversion.");
          return;
        }
        window.localStorage.setItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY, data.jobId);
        setAutoConvertConversionJobId(data.jobId);
        setConversionStatus(data);
        setAutoConvertMessage(
          data.message || `Step 2 of 3: Converting ${fileName} to test set...`,
        );
      } catch {
        window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
        setAutoConvertConversionJobId("");
        setPipelineFailed(true);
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
      setPipelineActive(true);
      setAutoConvertMessage("Step 1 of 3: Waiting for test plan creation...");
    }
    const storedConversionJobId = window.localStorage.getItem(
      AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY,
    );
    if (storedConversionJobId) {
      setAutoConvertConversionJobId(storedConversionJobId);
      setPipelineActive(true);
      setAutoConvertMessage("Step 2 of 3: Checking test set conversion status...");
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
        setPipelineFailed(true);
        setAutoConvertMessage(job.message || "Test plan creation failed before conversion.");
        return;
      }
      if (job.status !== "completed") {
        setAutoConvertMessage(
          job.message || "Step 1 of 3: Creating test plan (waiting for Ollama)...",
        );
        return;
      }
      if (autoConvertConversionJobId) {
        return;
      }
      if (!job.fileName) {
        window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
        setAutoConvertJobId("");
        setPipelineFailed(true);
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
          setConversionStatus(null);
          setPipelineFailed(true);
          setAutoConvertMessage(data.detail || "Conversion status is no longer available.");
          return;
        }
        setConversionStatus(data);
        if (data.status === "failed") {
          window.localStorage.removeItem(AUTO_CONVERT_JOB_STORAGE_KEY);
          window.localStorage.removeItem(AUTO_CONVERT_CONVERSION_JOB_STORAGE_KEY);
          setAutoConvertConversionJobId("");
          setAutoConvertJobId("");
          setPipelineFailed(true);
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
          setPipelineFinished(true);
          setAutoConvertMessage(data.message || "Step 3 of 3: Complete.");
          window.dispatchEvent(
            new CustomEvent("test-set-conversion-completed", { detail: data }),
          );
          router.refresh();
          return;
        }
        setAutoConvertMessage(
          data.message || "Step 2 of 3: Converting test plan to test set...",
        );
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
  }, [autoConvertConversionJobId, autoConvertJobId, router]);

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
  const pipelineSteps = buildPipelineSteps();
  const showPipelinePanel =
    pipelineActive || pipelineRunning || pipelineFinished || pipelineFailed;
  const activePipelineStep = pipelineSteps.find((step) => step.status === "active");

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
        {pipelineRunning
          ? "Create Test Plan & Test Cases running"
          : queueIsFull
            ? "Queue full"
            : "Create Test Plan & Test Cases"}
      </button>

      {showPipelinePanel ? (
        <section
          className={`test-plan-pipeline test-plan-pipeline-${pipelineFinished ? "completed" : pipelineFailed ? "failed" : "running"}`}
          aria-live="polite"
          aria-label="Create test plan and test cases progress"
        >
          <div className="test-plan-pipeline-header">
            <h3>Process status</h3>
            <p className="test-plan-pipeline-summary">
              {pipelineFinished
                ? "All steps completed."
                : pipelineFailed
                  ? "Process stopped before completion."
                  : activePipelineStep
                    ? `Current step: ${activePipelineStep.label}`
                    : autoConvertMessage || "Preparing..."}
            </p>
          </div>
          <ol className="test-plan-pipeline-steps">
            {pipelineSteps.map((step, index) => (
              <li
                key={step.id}
                className={`test-plan-pipeline-step test-plan-pipeline-step-${step.status}`}
              >
                <span className="test-plan-pipeline-step-index">{index + 1}</span>
                <div className="test-plan-pipeline-step-body">
                  <span className="test-plan-pipeline-step-label">{step.label}</span>
                  <span className="test-plan-pipeline-step-status">{step.status}</span>
                  <p className="test-plan-pipeline-step-detail">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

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
