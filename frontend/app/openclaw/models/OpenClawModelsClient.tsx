"use client";

import { useEffect, useState } from "react";

type Props = {
  initialText: string;
  filePath: string;
};

export default function OpenClawModelsClient({ initialText, filePath }: Props) {
  const [text, setText] = useState(initialText);
  const [savedText, setSavedText] = useState(initialText);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [statusMessage, setStatusMessage] = useState("");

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
      const response = await fetch("/api/openclaw/config", {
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
      const response = await fetch("/api/openclaw/config", { cache: "no-store" });
      const data = (await response.json()) as { text?: string; detail?: string };
      if (!response.ok || typeof data.text !== "string") {
        setStatus("error");
        setStatusMessage(data.detail || "Could not reload configuration.");
        return;
      }
      setSavedText(data.text);
      setText(data.text);
      setStatus("saved");
      setStatusMessage("Reloaded from disk.");
    } catch (error) {
      setStatus("error");
      setStatusMessage(error instanceof Error ? error.message : "Could not reload configuration.");
    }
  }

  return (
    <section className="card testing-card" aria-labelledby="openclaw-config-title">
      <h2 id="openclaw-config-title">config.local.json</h2>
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
        aria-label="OpenClaw configuration JSON"
      />
    </section>
  );
}
