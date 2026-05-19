"use client";

import { useEffect, useState } from "react";

type ConfigurationsClientProps = {
  initialText: string;
  filePath: string;
  initialSyncSummary?: string;
  initialSyncOk?: boolean;
};

export default function ConfigurationsClient({
  initialText,
  filePath,
  initialSyncSummary = "",
  initialSyncOk = true,
}: ConfigurationsClientProps) {
  const [text, setText] = useState(initialText);
  const [savedText, setSavedText] = useState(initialText);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    initialSyncSummary ? (initialSyncOk ? "saved" : "error") : "idle",
  );
  const [statusMessage, setStatusMessage] = useState(initialSyncSummary);

  const isDirty = text !== savedText;

  useEffect(() => {
    if (status !== "saved") return;
    const timer = window.setTimeout(() => {
      setStatus("idle");
      setStatusMessage("");
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function save() {
    setStatus("saving");
    setStatusMessage("Saving...");
    try {
      const response = await fetch("/api/configurations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = (await response.json()) as { text?: string; detail?: string };
      if (!response.ok) {
        setStatus("error");
        setStatusMessage(data.detail || "Could not save configuration.");
        return;
      }
      const newText = data.text || text;
      setSavedText(newText);
      setText(newText);
      setStatus("saved");
      setStatusMessage("Configuration saved.");
    } catch (error) {
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Could not save configuration.");
    }
  }

  function revert() {
    setText(savedText);
    setStatus("idle");
    setStatusMessage("");
  }

  async function reload() {
    setStatus("saving");
    setStatusMessage("Reloading...");
    try {
      const response = await fetch("/api/configurations", { cache: "no-store" });
      const data = (await response.json()) as { text?: string; detail?: string };
      if (!response.ok || typeof data.text !== "string") {
        setStatus("error");
        setStatusMessage(data.detail || "Could not reload configuration.");
        return;
      }
      setSavedText(data.text);
      setText(data.text);
      setStatus("saved");
      setStatusMessage("Configuration reloaded.");
    } catch (error) {
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Could not reload configuration.");
    }
  }

  async function syncFromOllama() {
    setStatus("saving");
    setStatusMessage("Syncing with Ollama...");
    try {
      const response = await fetch("/api/configurations/sync", {
        method: "POST",
        cache: "no-store",
      });
      const data = (await response.json()) as {
        ok?: boolean;
        added?: string[];
        total?: number;
        detail?: string;
        text?: string;
      };
      if (typeof data.text === "string") {
        setSavedText(data.text);
        setText(data.text);
      }
      if (!data.ok) {
        setStatus("error");
        setStatusMessage(data.detail || "Could not reach Ollama at 127.0.0.1:11434.");
        return;
      }
      const added = data.added || [];
      const total = data.total ?? 0;
      setStatus("saved");
      setStatusMessage(
        added.length > 0
          ? `Added ${added.length} model${added.length === 1 ? "" : "s"}: ${added.join(", ")}.`
          : `Already in sync with Ollama (${total} model${total === 1 ? "" : "s"}).`,
      );
    } catch (error) {
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Could not sync with Ollama.");
    }
  }

  return (
    <section className="card testing-card" aria-labelledby="configurations-title">
      <h2 id="configurations-title">config.json</h2>
      <p className="subtitle">
        File path: <code>{filePath}</code>
      </p>

      <div className="configurations-toolbar">
        <button
          className="btn-primary"
          type="button"
          onClick={save}
          disabled={!isDirty || status === "saving"}
        >
          {status === "saving" ? "Saving..." : "Save changes"}
        </button>
        <button
          type="button"
          className="configurations-secondary"
          onClick={revert}
          disabled={!isDirty || status === "saving"}
        >
          Revert
        </button>
        <button
          type="button"
          className="configurations-secondary"
          onClick={reload}
          disabled={status === "saving"}
        >
          Reload from disk
        </button>
        <button
          type="button"
          className="configurations-secondary"
          onClick={syncFromOllama}
          disabled={status === "saving"}
        >
          Sync from Ollama
        </button>
        {statusMessage ? (
          <span className={`configurations-status configurations-status-${status}`}>
            {statusMessage}
          </span>
        ) : null}
      </div>

      <textarea
        className="configurations-editor"
        spellCheck={false}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label="Configuration JSON"
      />

      <details className="configurations-help">
        <summary>Schema reference</summary>
        <ul>
          <li>
            <code>localModels</code> (array of strings, required) — list of Ollama model tags the
            test plan creator and converter accept. Example:{" "}
            <code>{`["qwen2.5:14b", "gpt-oss:20b"]`}</code>
          </li>
        </ul>
        <p className="findings-count-note">
          Saved changes take effect immediately for new test plan and conversion requests; existing
          jobs continue with the model they were started with.
        </p>
        <p className="findings-count-note">
          This page also reconciles with the Ollama daemon
          (<code>127.0.0.1:11434</code>) on every visit: any model installed there but missing here
          gets appended automatically. Use <em>Sync from Ollama</em> to run that check on demand.
          Entries are never removed automatically, so you can keep aspirational tags before
          downloading them.
        </p>
      </details>
    </section>
  );
}
