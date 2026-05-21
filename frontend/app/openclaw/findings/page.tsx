import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

import OpenClawFindingsClient from "./OpenClawFindingsClient";

export const metadata = {
  title: "QA Findings - django-login-app",
  description: "OpenClaw-managed QA findings index.",
};

export const dynamic = "force-dynamic";

function findingsPath(): string {
  return resolve(process.cwd(), "..", "qa", "findings.md");
}

export default async function OpenClawFindingsPage() {
  const path = findingsPath();
  let content = "";
  let mtime = 0;

  try {
    const [text, fileStat] = await Promise.all([readFile(path, "utf8"), stat(path)]);
    content = text;
    mtime = fileStat.mtimeMs;
  } catch {
    content = "# QA findings\n\n`qa/findings.md` was not found. Run an OpenClaw round to generate findings.\n";
  }

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>QA Findings</h1>
        </div>
        <p className="findings-subtitle">
          Top-level findings index maintained by OpenClaw. The synthesize phase refreshes the
          OpenClaw-managed block in <code>qa/findings.md</code> after each round.
        </p>
      </header>

      <main className="findings-main">
        <OpenClawFindingsClient
          initialContent={content}
          initialMtime={mtime}
          filePath="qa/findings.md"
        />
      </main>
    </div>
  );
}
