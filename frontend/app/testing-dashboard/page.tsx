"use client";

import { useEffect, useState } from "react";

type TargetEnvironment = "local" | "production";

export default function TestingDashboardPage() {
  const [visibleTarget, setVisibleTarget] = useState<TargetEnvironment | null>(null);

  useEffect(() => {
    const hostname = window.location.hostname;
    const target =
      hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1"
        ? "local"
        : "production";
    setVisibleTarget(
      target,
    );
  }, []);

  return (
    <div className="centered-page">
      <main className="home-stack">
        <section className="card testing-card" aria-labelledby="testing-dashboard-title">
          <h2 id="testing-dashboard-title">Testing Dashboard</h2>
          <p className="subtitle">
            {visibleTarget === "production"
              ? "Open production test runs and reports."
              : "Open local test runs, test plans, and reports."}
          </p>

        </section>
      </main>
    </div>
  );
}
