import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import OpenClawDocsClient from "./OpenClawDocsClient";

export const metadata = {
  title: "OpenClaw Documentation - django-login-app",
  description: "OpenClaw harness documentation.",
};

export const dynamic = "force-dynamic";

type DocEntry = { name: string; title: string; mtime: number };

function docsDir(): string {
  return resolve(process.cwd(), "..", "qa", "openclaw", "docs");
}

function titleFromName(name: string): string {
  return name.replace(/\.md$/i, "").replace(/[_-]/g, " ");
}

async function listDocs(): Promise<DocEntry[]> {
  try {
    const dir = docsDir();
    const entries = await readdir(dir);
    const mds = entries.filter((n) => /\.md$/i.test(n));
    const enriched = await Promise.all(
      mds.map(async (name) => {
        try {
          const st = await stat(join(dir, name));
          return { name, title: titleFromName(name), mtime: st.mtimeMs };
        } catch {
          return null;
        }
      }),
    );
    return enriched
      .filter((d): d is DocEntry => d !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

async function readDoc(name: string): Promise<string | null> {
  try {
    return await readFile(join(docsDir(), name), "utf8");
  } catch {
    return null;
  }
}

export default async function OpenClawDocsPage({
  searchParams,
}: {
  searchParams: Promise<{ doc?: string }>;
}) {
  const docs = await listDocs();
  const params = await searchParams;
  const requested = params.doc;
  const validNames = new Set(docs.map((d) => d.name));
  const initialName =
    requested && validNames.has(requested)
      ? requested
      : docs.find((d) => d.name === "RUNNER.md")?.name ?? docs[0]?.name ?? null;
  const initialContent = initialName ? await readDoc(initialName) : null;

  return (
    <div className="findings-page">
      <header className="findings-header">
        <div className="findings-header-top">
          <h1>OpenClaw Documentation</h1>
        </div>
        <p className="findings-subtitle">
          Reference docs for the OpenClaw harness. Source files live under{" "}
          <code>qa/openclaw/docs/</code> and are rendered here as Markdown text.
        </p>
      </header>

      <main className="findings-main">
        <OpenClawDocsClient
          docs={docs}
          initialDoc={
            initialName && initialContent !== null
              ? { name: initialName, content: initialContent }
              : null
          }
        />
      </main>
    </div>
  );
}
