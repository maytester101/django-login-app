import { configFilePath, readConfigText } from "../../lib/app-config";
import { syncOllamaModels } from "../../lib/ollama-sync";
import ConfigurationsClient from "./ConfigurationsClient";

export const metadata = {
  title: "Configurations - django-login-app",
  description: "Edit the application configuration file (local AI models, etc.).",
};

export const dynamic = "force-dynamic";

export default async function ConfigurationsPage() {
  const syncResult = await syncOllamaModels();
  const text = await readConfigText();
  const filePath = configFilePath();

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>Configurations</h1>
        </div>
        <p className="findings-subtitle">
          Application configuration is stored in <code>config.json</code> at the repo root.
          Edits below are written immediately and take effect on the next request.
        </p>
      </header>

      <main className="findings-main">
        <ConfigurationsClient
          initialText={text}
          filePath={filePath}
          initialSyncSummary={
            syncResult.ok
              ? syncResult.added.length > 0
                ? `Auto-added ${syncResult.added.length} new Ollama model${
                    syncResult.added.length === 1 ? "" : "s"
                  }: ${syncResult.added.join(", ")}.`
                : `In sync with Ollama (${syncResult.total} model${
                    syncResult.total === 1 ? "" : "s"
                  }).`
              : syncResult.detail || "Could not reach Ollama at 127.0.0.1:11434."
          }
          initialSyncOk={syncResult.ok}
        />
      </main>
    </div>
  );
}
