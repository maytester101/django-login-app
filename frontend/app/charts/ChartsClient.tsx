"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  type ChartGrouping,
  type ChartKind,
  type ChartPoint,
  type SavedChart,
  buildChartPoints,
  chartMaxValue,
  defaultChartTitle,
  linePolyline,
  pieGradient,
} from "@/lib/chart-data";
import { ApiError, LoginAttempt, api } from "@/lib/api";

function groupingLabel(grouping: ChartGrouping): string {
  if (grouping === "by-day") {
    return "by day";
  }
  if (grouping === "by-hour") {
    return "by hour";
  }
  return "by outcome";
}

function isUserChartId(id: number | string): id is number {
  return typeof id === "number";
}

function ChartPreview({ points, kind }: { points: ChartPoint[]; kind: ChartKind }) {
  const max = chartMaxValue(points);
  const total = points.reduce((sum, p) => sum + p.value, 0);

  if (total === 0) {
    return <p className="user-chart-empty">No data for this chart yet.</p>;
  }

  if (kind === "pie") {
    return (
      <div className="user-chart-pie-wrap">
        <div
          className="user-chart-pie"
          style={{ background: pieGradient(points) }}
          role="img"
          aria-label="Pie chart"
        />
        <ul className="user-chart-legend">
          {points.map((point) => (
            <li
              key={point.label}
              className={`user-chart-legend-item user-chart-legend-${point.tone ?? "neutral"}`}
            >
              <span>{point.label}</span>
              <strong>{point.value}</strong>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (kind === "line") {
    const width = Math.max(280, points.length * 36);
    const height = 160;
    return (
      <div className="user-chart-line-wrap">
        <svg
          className="user-chart-line"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-label="Line chart"
        >
          <polyline
            fill="none"
            stroke="var(--accent)"
            strokeWidth="2.5"
            strokeLinejoin="round"
            points={linePolyline(points, width, height)}
          />
        </svg>
        <div className="user-chart-line-labels">
          {points.map((point) => (
            <span key={point.label}>{point.label}</span>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="user-chart-bars" role="img" aria-label="Bar chart">
      {points.map((point) => (
        <div className="user-chart-bar-group" key={point.label}>
          <div className="user-chart-bar-track">
            <div
              className={`user-chart-bar-fill user-chart-bar-${point.tone ?? "neutral"}`}
              style={{ height: `${(point.value / max) * 100}%` }}
            />
          </div>
          <span className="user-chart-bar-value">{point.value}</span>
          <span className="user-chart-bar-label">{point.label}</span>
        </div>
      ))}
    </div>
  );
}

function ChartCard({
  chart,
  points,
  canManage,
  onTogglePublic,
  onRemove,
}: {
  chart: SavedChart;
  points: ChartPoint[];
  canManage?: boolean;
  onTogglePublic?: (chart: SavedChart) => void;
  onRemove?: (id: number) => void;
}) {
  return (
    <article className="user-chart-card">
      <header className="user-chart-card-header">
        <div>
          <h3>{chart.title}</h3>
          <p className="user-chart-meta">
            {chart.kind} · {groupingLabel(chart.grouping)}
            {chart.owner ? (
              <>
                {" "}
                · by <strong>{chart.owner}</strong>
              </>
            ) : null}
            {chart.isPublic ? (
              <span className="user-chart-badge">Public</span>
            ) : (
              <span className="user-chart-badge user-chart-badge-private">Private</span>
            )}
          </p>
        </div>
        {canManage && isUserChartId(chart.id) ? (
          <div className="user-chart-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onTogglePublic?.(chart)}
            >
              {chart.isPublic ? "Make private" : "Make public"}
            </button>
            <button
              type="button"
              className="btn-secondary user-chart-remove"
              onClick={() => onRemove?.(chart.id)}
            >
              Remove
            </button>
          </div>
        ) : null}
      </header>
      <ChartPreview kind={chart.kind} points={points} />
    </article>
  );
}

export default function ChartsClient() {
  const [signedIn, setSignedIn] = useState(false);
  const [username, setUsername] = useState("");
  const [attempts, setAttempts] = useState<LoginAttempt[]>([]);
  const [myCharts, setMyCharts] = useState<SavedChart[]>([]);
  const [communityCharts, setCommunityCharts] = useState<SavedChart[]>([]);
  const [publicCharts, setPublicCharts] = useState<SavedChart[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ChartKind>("bar");
  const [grouping, setGrouping] = useState<ChartGrouping>("by-day");
  const [isPublic, setIsPublic] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadPublicCharts() {
      setLoading(true);
      setError("");
      try {
        const [community, shared] = await Promise.all([
          api.charts.community(),
          api.charts.public(),
        ]);
        if (!active) {
          return;
        }
        setCommunityCharts(community);
        setPublicCharts(shared);
      } catch (err) {
        if (!active) {
          return;
        }
        setError(err instanceof ApiError ? err.message : "Could not load charts.");
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    async function loadPersonalCharts() {
      try {
        const user = await api.me();
        const [rows, mine] = await Promise.all([api.attempts(), api.charts.mine()]);
        if (!active) {
          return;
        }
        setSignedIn(true);
        setUsername(user.username);
        setAttempts(rows);
        setMyCharts(mine);
      } catch {
        if (!active) {
          return;
        }
        setSignedIn(false);
        setUsername("");
        setAttempts([]);
        setMyCharts([]);
      }
    }

    void loadPublicCharts();
    void loadPersonalCharts();

    return () => {
      active = false;
    };
  }, []);

  const myPointsByChart = useMemo(() => {
    const map = new Map<number, ChartPoint[]>();
    for (const chart of myCharts) {
      if (isUserChartId(chart.id)) {
        map.set(chart.id, buildChartPoints(attempts, chart.grouping));
      }
    }
    return map;
  }, [myCharts, attempts]);

  const userPublicCharts = useMemo(
    () =>
      signedIn
        ? publicCharts.filter((chart) => chart.owner !== username)
        : publicCharts,
    [publicCharts, signedIn, username],
  );

  const visibleCharts = useMemo(
    () => [...communityCharts, ...userPublicCharts],
    [communityCharts, userPublicCharts],
  );

  async function refreshCharts() {
    const [community, shared] = await Promise.all([
      api.charts.community(),
      api.charts.public(),
    ]);
    setCommunityCharts(community);
    setPublicCharts(shared);
    if (signedIn) {
      setMyCharts(await api.charts.mine());
    }
  }

  async function onCreateChart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signedIn) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api.charts.create({
        title: title.trim() || defaultChartTitle(grouping, kind),
        kind,
        grouping,
        isPublic,
      });
      setTitle("");
      await refreshCharts();
      setMyCharts(await api.charts.mine());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save chart.");
    } finally {
      setSaving(false);
    }
  }

  async function onTogglePublic(chart: SavedChart) {
    if (!isUserChartId(chart.id)) {
      return;
    }
    setError("");
    try {
      await api.charts.update(chart.id, { isPublic: !chart.isPublic });
      await refreshCharts();
      setMyCharts(await api.charts.mine());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update chart.");
    }
  }

  async function onRemoveChart(id: number) {
    setError("");
    try {
      await api.charts.delete(id);
      await refreshCharts();
      setMyCharts(await api.charts.mine());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete chart.");
    }
  }

  if (loading) {
    return (
      <div className="card-wide">
        <p className="subtitle">Loading charts…</p>
      </div>
    );
  }

  return (
    <div className="card-wide user-charts-page">
      <header className="page-header">
        <div>
          <h1>Charts</h1>
          <p className="subtitle">
            Open to everyone — no sign-in required. Community charts use anonymous
            aggregate login data.
          </p>
          {signedIn ? (
            <p className="user-line">
              Signed in as <strong>{username}</strong> — you can also create personal
              charts below.
            </p>
          ) : null}
        </div>
      </header>

      {error ? (
        <div className="alert-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="user-charts-gallery">
        <h2>Charts</h2>
        {visibleCharts.length === 0 ? (
          <p className="empty">No charts to display yet.</p>
        ) : (
          <div className="user-charts-grid">
            {visibleCharts.map((chart) => (
              <ChartCard
                key={String(chart.id)}
                chart={chart}
                points={
                  chart.points ??
                  (isUserChartId(chart.id) ? myPointsByChart.get(chart.id) : undefined) ??
                  []
                }
                canManage={signedIn && chart.owner === username && isUserChartId(chart.id)}
                onTogglePublic={onTogglePublic}
                onRemove={onRemoveChart}
              />
            ))}
          </div>
        )}
      </section>

      {signedIn ? (
        <>
          <section className="user-chart-builder card">
            <h2>Create your chart</h2>
            <p className="subtitle">
              {attempts.length} attempt{attempts.length === 1 ? "" : "s"} available for{" "}
              <strong>{username}</strong>. Public charts appear in the gallery above.
            </p>
            <form className="user-chart-form" onSubmit={onCreateChart}>
              <label htmlFor="chart-title">Chart title</label>
              <input
                id="chart-title"
                name="chart-title"
                type="text"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={defaultChartTitle(grouping, kind)}
              />

              <label htmlFor="chart-kind">Chart type</label>
              <select
                id="chart-kind"
                name="chart-kind"
                value={kind}
                onChange={(event) => setKind(event.target.value as ChartKind)}
              >
                <option value="bar">Bar</option>
                <option value="line">Line (trend)</option>
                <option value="pie">Pie</option>
              </select>

              <label htmlFor="chart-grouping">Group data by</label>
              <select
                id="chart-grouping"
                name="chart-grouping"
                value={grouping}
                onChange={(event) => setGrouping(event.target.value as ChartGrouping)}
              >
                <option value="by-day">Day (last 14 days)</option>
                <option value="by-hour">Hour of day (UTC)</option>
                <option value="by-outcome">Success vs failed</option>
              </select>

              <label className="user-chart-public-toggle">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(event) => setIsPublic(event.target.checked)}
                />
                <span>Make chart public (visible to everyone)</span>
              </label>

              <button type="submit" disabled={saving}>
                {saving ? "Saving…" : "Create chart"}
              </button>
            </form>
          </section>

          <section className="user-charts-gallery">
            <h2>Your private charts</h2>
            {myCharts.filter((c) => !c.isPublic).length === 0 ? (
              <p className="empty">You have no private charts.</p>
            ) : (
              <div className="user-charts-grid">
                {myCharts
                  .filter((chart) => !chart.isPublic && isUserChartId(chart.id))
                  .map((chart) => (
                    <ChartCard
                      key={`mine-${chart.id}`}
                      chart={chart}
                      points={myPointsByChart.get(chart.id as number) ?? []}
                      canManage
                      onTogglePublic={onTogglePublic}
                      onRemove={onRemoveChart}
                    />
                  ))}
              </div>
            )}
          </section>
        </>
      ) : (
        <p className="subtitle user-chart-signin-hint">
          Optional: <Link href="/">sign in</Link> to create charts from your own login
          attempt history.
        </p>
      )}
    </div>
  );
}
