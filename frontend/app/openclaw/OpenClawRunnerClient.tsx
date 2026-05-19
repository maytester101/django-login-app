"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type PhaseId = string;

type PhaseDef = { id: PhaseId; label: string; defaultOn: boolean };

type PhaseRun = {
  id: PhaseId;
  label: string;
  status: "pending" | "running" | "completed" | "failed" | "skipped";
  exitCode: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  message?: string;
};

type Job = {
  id: string;
  round: number;
  status: "queued" | "running" | "completed" | "failed";
  phases: PhaseRun[];
  logFile: string;
  logRelPath: string;
  planFile: string | null;
  summaryFile: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
};

type Props = {
  initialActive: Job | null;
  initialHistory: Job[];
  initialNextRound: number;
  allPhases: PhaseDef[];
};

const PHASE_STATUS_LABEL: Record<PhaseRun["status"], string> = {
  pending: "pending",
  running: "running",
  completed: "ok",
  failed: "fail",
  skipped: "skip",
};

function formatDuration(startedAt: string | null, finishedAt: string | null): string {
  if (!startedAt) return "";
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  const ms = end - new Date(startedAt).getTime();
  if (ms < 0) return "";
  if (ms < 1000) return `${ms}ms`;
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  return `${m}m ${rs}s`;
}

function shortTime(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString();
  } catch {
    return "";
  }
}

export default function OpenClawRunnerClient({
  initialActive,
  initialHistory,
  initialNextRound,
  allPhases,
}: Props) {
  const [round, setRound] = useState<number>(initialNextRound);
  const [selectedPhases, setSelectedPhases] = useState<Set<PhaseId>>(() => {
    return new Set(allPhases.filter((p) => p.defaultOn).map((p) => p.id));
  });
  const [activeJob, setActiveJob] = useState<Job | null>(initialActive);
  const [history, setHistory] = useState<Job[]>(initialHistory);
  const [log, setLog] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [autoScroll, setAutoScroll] = useState<boolean>(true);
  const logRef = useRef<HTMLPreElement | null>(null);

  const isRunning = activeJob?.status === "running" || activeJob?.status === "queued";

  const togglePhase = useCallback((id: PhaseId) => {
    setSelectedPhases((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = useCallback(() => {
    setSelectedPhases(new Set(allPhases.map((p) => p.id)));
  }, [allPhases]);

  const selectDefault = useCallback(() => {
    setSelectedPhases(new Set(allPhases.filter((p) => p.defaultOn).map((p) => p.id)));
  }, [allPhases]);

  const selectNone = useCallback(() => {
    setSelectedPhases(new Set());
  }, []);

  const fetchJob = useCallback(async (jobId: string): Promise<{ job: Job; log: string } | null> => {
    try {
      const res = await fetch(`/api/openclaw/runs/${jobId}`, { cache: "no-store" });
      if (!res.ok) return null;
      return (await res.json()) as { job: Job; log: string };
    } catch {
      return null;
    }
  }, []);

  const fetchListing = useCallback(async () => {
    try {
      const res = await fetch("/api/openclaw/runs", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        active: Job | null;
        history: Job[];
        nextRound: number;
      };
      setHistory(data.history || []);
      if (!activeJob && data.active) {
        setActiveJob(data.active);
      }
      if (!isRunning && !activeJob) {
        setRound(data.nextRound || 1);
      }
    } catch {
    }
  }, [activeJob, isRunning]);

  const activeJobId = activeJob?.id ?? null;
  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const tick = async () => {
      const result = await fetchJob(activeJobId);
      if (cancelled || !result) return;
      setActiveJob(result.job);
      setLog(result.log);
      if (result.job.status === "completed" || result.job.status === "failed") {
        await fetchListing();
      }
    };
    void tick();
    const interval = window.setInterval(tick, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [activeJobId, fetchJob, fetchListing]);

  useEffect(() => {
    if (!autoScroll) return;
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [log, autoScroll]);

  async function startRound() {
    if (isStarting || isRunning) return;
    setIsStarting(true);
    setStatusMessage("");
    setLog("");
    try {
      const res = await fetch("/api/openclaw/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          round,
          phases: Array.from(selectedPhases),
        }),
      });
      const data = (await res.json()) as { job?: Job; detail?: string };
      if (!res.ok || !data.job) {
        setStatusMessage(data.detail || "Could not start round.");
        return;
      }
      setActiveJob(data.job);
      setStatusMessage(`Started round ${data.job.round}. Tailing log...`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Could not start round.");
    } finally {
      setIsStarting(false);
    }
  }

  async function cancelRound() {
    if (!activeJob) return;
    try {
      const res = await fetch(`/api/openclaw/runs/${activeJob.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { detail?: string } | null;
        setStatusMessage(data?.detail || "Could not cancel.");
        return;
      }
      setStatusMessage("Cancel signal sent.");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Could not cancel.");
    }
  }

  const phaseRows = useMemo(() => {
    const byId = new Map<PhaseId, PhaseRun>(
      (activeJob?.phases ?? []).map((p) => [p.id, p]),
    );
    return allPhases.map((p) => {
      const run = byId.get(p.id);
      const selected = selectedPhases.has(p.id);
      return { def: p, run, selected };
    });
  }, [allPhases, activeJob, selectedPhases]);

  return (
    <div className="openclaw-runner">
      <section className="openclaw-runner-controls">
        <div className="openclaw-runner-controls-row">
          <label className="openclaw-runner-round">
            <span>Round</span>
            <input
              type="number"
              min={1}
              max={9999}
              value={round}
              onChange={(e) => setRound(Math.max(1, Number(e.target.value) || 1))}
              disabled={isRunning || isStarting}
            />
          </label>
          <div className="openclaw-runner-phase-actions">
            <button type="button" onClick={selectAll} disabled={isRunning}>
              all
            </button>
            <button type="button" onClick={selectDefault} disabled={isRunning}>
              default
            </button>
            <button type="button" onClick={selectNone} disabled={isRunning}>
              none
            </button>
          </div>
        </div>
        <ul className="openclaw-runner-phases">
          {phaseRows.map(({ def, run, selected }) => {
            const status = run?.status ?? "pending";
            const duration = run ? formatDuration(run.startedAt, run.finishedAt) : "";
            return (
              <li
                key={def.id}
                className={`openclaw-runner-phase status-${status}${selected ? " enabled" : " disabled"}`}
              >
                <label>
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={() => togglePhase(def.id)}
                    disabled={isRunning || isStarting}
                  />
                  <span className="openclaw-runner-phase-label">{def.label}</span>
                </label>
                <span className={`openclaw-runner-phase-status status-${status}`}>
                  {PHASE_STATUS_LABEL[status as keyof typeof PHASE_STATUS_LABEL]}
                  {duration ? ` · ${duration}` : ""}
                </span>
              </li>
            );
          })}
        </ul>

        <div className="openclaw-runner-actions">
          <button
            type="button"
            className="openclaw-runner-start"
            onClick={startRound}
            disabled={isStarting || isRunning || selectedPhases.size === 0}
          >
            {isStarting ? "Starting..." : isRunning ? "Running..." : `Run round ${round}`}
          </button>
          {isRunning ? (
            <button
              type="button"
              className="openclaw-runner-cancel"
              onClick={cancelRound}
            >
              Cancel
            </button>
          ) : null}
          {statusMessage ? (
            <span className="openclaw-runner-status-msg">{statusMessage}</span>
          ) : null}
        </div>
      </section>

      {activeJob ? (
        <section className="openclaw-runner-active">
          <header className="openclaw-runner-active-header">
            <div>
              <strong>Job:</strong> <code>{activeJob.id}</code>
            </div>
            <div>
              <strong>Status:</strong>{" "}
              <span className={`openclaw-runner-status-pill status-${activeJob.status}`}>
                {activeJob.status}
              </span>
            </div>
            <div>
              <strong>Started:</strong> {shortTime(activeJob.startedAt)}
              {activeJob.finishedAt ? ` → ${shortTime(activeJob.finishedAt)}` : ""}
            </div>
            {activeJob.planFile ? (
              <div>
                <strong>Plan:</strong> <code>{activeJob.planFile}</code>
              </div>
            ) : null}
            {activeJob.summaryFile ? (
              <div>
                <strong>Summary:</strong> <code>{activeJob.summaryFile}</code>
              </div>
            ) : null}
            {activeJob.error ? (
              <div className="openclaw-runner-error">
                <strong>Error:</strong> {activeJob.error}
              </div>
            ) : null}
          </header>

          <div className="openclaw-runner-log-toolbar">
            <span>
              <code>{activeJob.logRelPath}</code>
            </span>
            <label className="openclaw-runner-autoscroll">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
              />{" "}
              auto-scroll
            </label>
          </div>
          <pre ref={logRef} className="openclaw-runner-log">
            {log || "(no output yet)"}
          </pre>
        </section>
      ) : null}

      <section className="openclaw-runner-history">
        <h2>Recent rounds</h2>
        {history.length === 0 ? (
          <p className="openclaw-runner-history-empty">No rounds yet.</p>
        ) : (
          <ul className="openclaw-runner-history-list">
            {history.slice(0, 10).map((job) => (
              <li
                key={job.id}
                className={`openclaw-runner-history-item status-${job.status}`}
              >
                <button
                  type="button"
                  className="openclaw-runner-history-id"
                  onClick={() => setActiveJob(job)}
                >
                  <code>{job.id}</code>
                </button>
                <span className={`openclaw-runner-status-pill status-${job.status}`}>
                  {job.status}
                </span>
                <span className="openclaw-runner-history-meta">
                  round {job.round} · {shortTime(job.createdAt)} ·{" "}
                  {formatDuration(job.startedAt, job.finishedAt) || "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
