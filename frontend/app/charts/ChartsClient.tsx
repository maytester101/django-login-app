"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  type ChartGrouping,
  type ChartKind,
  type ChartPoint,
  type SavedChart,
  buildChartPoints,
  defaultChartTitle,
} from "@/lib/chart-data";
import { ApiError, LoginAttempt, api } from "@/lib/api";
import InteractiveChart from "./InteractiveChart";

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
              onClick={() => {
                if (typeof chart.id === "number") onRemove?.(chart.id);
              }}
            >
              Remove
            </button>
          </div>
        ) : null}
      </header>
      <InteractiveChart kind={chart.kind} points={points} />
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
      ) : null}
    </div>
  );
}
