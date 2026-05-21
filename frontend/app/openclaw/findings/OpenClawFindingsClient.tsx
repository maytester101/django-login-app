"use client";

import { useCallback, useState } from "react";

type Props = {
  initialContent: string;
  initialMtime: number;
  filePath: string;
};

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "";
  }
}

export default function OpenClawFindingsClient({
  initialContent,
  initialMtime,
  filePath,
}: Props) {
  const [content, setContent] = useState(initialContent);
  const [mtime, setMtime] = useState(initialMtime);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/openclaw/findings", { cache: "no-store" });
      const data = (await res.json()) as {
        content?: string;
        mtime?: number;
        detail?: string;
      };
      if (!res.ok || typeof data.content !== "string") {
        setError(data.detail || "Could not reload findings.");
        return;
      }
      setContent(data.content);
      setMtime(data.mtime ?? mtime);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reload findings.");
    } finally {
      setLoading(false);
    }
  }, [mtime]);

  return (
    <section className="card testing-card openclaw-findings-card">
      <div className="openclaw-reports-viewer-header">
        <code>{filePath}</code>
        <span className="openclaw-reports-meta">
          Last updated {formatDate(mtime)}
          {loading ? " · Reloading…" : ""}
        </span>
        <button
          type="button"
          className="configurations-secondary"
          onClick={reload}
          disabled={loading}
        >
          Reload from disk
        </button>
      </div>
      {error ? <p className="openclaw-reports-error">{error}</p> : null}
      <pre className="openclaw-reports-content openclaw-findings-content">{content}</pre>
    </section>
  );
}
