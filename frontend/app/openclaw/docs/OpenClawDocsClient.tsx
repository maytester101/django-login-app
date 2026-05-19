"use client";

import { useCallback, useState } from "react";

type DocEntry = { name: string; title: string; mtime: number };

type Props = {
  docs: DocEntry[];
  initialDoc: { name: string; content: string } | null;
};

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return "";
  }
}

export default function OpenClawDocsClient({ docs, initialDoc }: Props) {
  const [selected, setSelected] = useState<{ name: string; content: string } | null>(
    initialDoc,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const openDoc = useCallback(async (name: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/openclaw/docs/${encodeURIComponent(name)}`, {
        cache: "no-store",
      });
      const data = (await res.json()) as { name?: string; content?: string; detail?: string };
      if (!res.ok || typeof data.content !== "string") {
        setError(data.detail || "Could not load doc.");
        return;
      }
      setSelected({ name: data.name || name, content: data.content });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load doc.");
    } finally {
      setLoading(false);
    }
  }, []);

  if (docs.length === 0) {
    return (
      <p className="openclaw-reports-empty">
        No documentation files yet. Drop a Markdown file into{" "}
        <code>qa/openclaw/docs/</code> and it will appear here.
      </p>
    );
  }

  return (
    <div className="openclaw-reports">
      <section className="openclaw-reports-section">
        <div className="openclaw-reports-split">
          <ul className="openclaw-reports-list">
            {docs.map((d) => (
              <li key={d.name}>
                <button
                  type="button"
                  className={
                    selected?.name === d.name
                      ? "openclaw-reports-item active"
                      : "openclaw-reports-item"
                  }
                  onClick={() => openDoc(d.name)}
                >
                  <code>{d.name}</code>
                  <span className="openclaw-reports-meta">{formatDate(d.mtime)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="openclaw-reports-viewer">
            {loading ? (
              <p>Loading...</p>
            ) : error ? (
              <p className="openclaw-reports-error">{error}</p>
            ) : selected ? (
              <>
                <div className="openclaw-reports-viewer-header">
                  <code>{selected.name}</code>
                </div>
                <pre className="openclaw-reports-content">{selected.content}</pre>
              </>
            ) : (
              <p className="openclaw-reports-empty">Pick a doc to view.</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
