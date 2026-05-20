import { openClawConfigPath, readOpenClawConfigText } from "../../../lib/openclaw-config";
import OpenClawModelsClient from "./OpenClawModelsClient";

export const metadata = {
  title: "OpenClaw config - django-login-app",
  description: "Edit qa/openclaw/config.local.json.",
};

export const dynamic = "force-dynamic";

export default async function OpenClawModelsPage() {
  const text = await readOpenClawConfigText();
  const filePath = openClawConfigPath();

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>OpenClaw config</h1>
        </div>
        <p className="findings-subtitle">
          Local harness settings in <code>qa/openclaw/config.local.json</code> (gitignored).
          Copy from <code>config.example.json</code> on first setup. Changes apply on the next
          OpenClaw script run.
        </p>
      </header>

      <main className="findings-main">
        <OpenClawModelsClient initialText={text} filePath={filePath} />
      </main>
    </div>
  );
}
