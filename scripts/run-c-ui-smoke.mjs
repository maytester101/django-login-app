#!/usr/bin/env node
/**
 * C-UI charts smoke test — writes output to .smoke-test-result.txt
 */
const cases = [
  "ui-page-charts",
  "api-charts-public",
  "api-charts-community",
  "api-charts-requires-auth",
  "api-charts-create",
  "ui-page-sign-in",
];

const res = await fetch("http://127.0.0.1:3002/api/agents/run", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ agent: "C-UI", target: "local", testCases: cases }),
});

const text = await res.text();
const fs = await import("node:fs/promises");
const path = await import("node:path");
const outPath = path.resolve(import.meta.dirname, "..", ".smoke-test-result.txt");
await fs.writeFile(
  outPath,
  `HTTP ${res.status}\n\n${text}\n`,
  "utf8",
);
console.log(`Wrote ${outPath}`);
console.log(text);
