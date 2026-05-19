"use client";

import { useCallback, useState } from "react";

type Entry = { name: string; round: number | null; mtime: number };

type Props = {
  plans: Entry[];
  summaries: Entry[];
  initialPlan: { name: string; content: string } | null;
  initialSummary: { name: string; content: string } | null;
};

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "";
  }
}

export default function OpenClawReportsClient({
  plans,
  summaries,
  initialPlan,
  initialSummary,
}: Props) {
  const [selectedPlan, setSelectedPlan] = useState<{ name: string; content: string } | null>(
    initialPlan,
  );
  const [selectedSummary, setSelectedSummary] = useState<
    { name: string; content: string } | null
  >(initialSummary);
  const [planLoading, setPlanLoading] = useState<boolean>(false);
  const [summaryLoading, setSummaryLoading] = useState<boolean>(false);
  const [planError, setPlanError] = useState<string>("");
  const [summaryError, setSummaryError] = useState<string>("");

  const openPlan = useCallback(async (name: string) => {
    setPlanLoading(true);
    setPlanError("");
    try {
      const res = await fetch(`/api/openclaw/plans/${encodeURIComponent(name)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as { name?: string; content?: string; detail?: string };
      if (!res.ok || typeof data.content !== "string") {
        setPlanError(data.detail || "Could not load plan.");
        setSelectedPlan(null);
        return;
      }
      setSelectedPlan({ name: data.name || name, content: data.content });
    } catch (err) {
      setPlanError(err instanceof Error ? err.message : "Could not load plan.");
    } finally {
      setPlanLoading(false);
    }
  }, []);

  const openSummary = useCallback(async (name: string) => {
    setSummaryLoading(true);
    setSummaryError("");
    try {
      const res = await fetch(`/api/openclaw/summaries/${encodeURIComponent(name)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as { name?: string; content?: string; detail?: string };
      if (!res.ok || typeof data.content !== "string") {
        setSummaryError(data.detail || "Could not load summary.");
        setSelectedSummary(null);
        return;
      }
      setSelectedSummary({ name: data.name || name, content: data.content });
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : "Could not load summary.");
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  return (
    <div className="openclaw-reports">
      <section className="openclaw-reports-section">
        <h2>Round summaries</h2>
        {summaries.length === 0 ? (
          <p className="openclaw-reports-empty">
            No summaries yet. Run a round and the synthesizer will leave one here.
          </p>
        ) : (
          <div className="openclaw-reports-split">
            <ul className="openclaw-reports-list">
              {summaries.map((s) => (
                <li key={s.name}>
                  <button
                    type="button"
                    className={
                      selectedSummary?.name === s.name
                        ? "openclaw-reports-item active"
                        : "openclaw-reports-item"
                    }
                    onClick={() => openSummary(s.name)}
                  >
                    <code>{s.name}</code>
                    <span className="openclaw-reports-meta">{formatDate(s.mtime)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="openclaw-reports-viewer">
              {summaryLoading ? (
                <p>Loading...</p>
              ) : summaryError ? (
                <p className="openclaw-reports-error">{summaryError}</p>
              ) : selectedSummary ? (
                <>
                  <div className="openclaw-reports-viewer-header">
                    <code>{selectedSummary.name}</code>
                  </div>
                  <pre className="openclaw-reports-content">{selectedSummary.content}</pre>
                </>
              ) : (
                <p className="openclaw-reports-empty">Pick a summary to view.</p>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="openclaw-reports-section">
        <h2>Round charters (plans)</h2>
        {plans.length === 0 ? (
          <p className="openclaw-reports-empty">
            No plans yet. Run the <code>draft-plan</code> phase to create one.
          </p>
        ) : (
          <div className="openclaw-reports-split">
            <ul className="openclaw-reports-list">
              {plans.map((p) => (
                <li key={p.name}>
                  <button
                    type="button"
                    className={
                      selectedPlan?.name === p.name
                        ? "openclaw-reports-item active"
                        : "openclaw-reports-item"
                    }
                    onClick={() => openPlan(p.name)}
                  >
                    <code>{p.name}</code>
                    <span className="openclaw-reports-meta">{formatDate(p.mtime)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="openclaw-reports-viewer">
              {planLoading ? (
                <p>Loading...</p>
              ) : planError ? (
                <p className="openclaw-reports-error">{planError}</p>
              ) : selectedPlan ? (
                <>
                  <div className="openclaw-reports-viewer-header">
                    <code>{selectedPlan.name}</code>
                  </div>
                  <pre className="openclaw-reports-content">{selectedPlan.content}</pre>
                </>
              ) : (
                <p className="openclaw-reports-empty">Pick a plan to view.</p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
