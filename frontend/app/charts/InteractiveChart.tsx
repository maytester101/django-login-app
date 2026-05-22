"use client";

import { useMemo, useState } from "react";
import {
  type ChartKind,
  type ChartPoint,
  chartMaxValue,
  linePointCoords,
  pieSlices,
  pointColor,
} from "@/lib/chart-data";

function toneClass(tone?: ChartPoint["tone"]): string {
  return `user-chart-tone-${tone ?? "neutral"}`;
}

function ChartTooltip({
  point,
  total,
}: {
  point: ChartPoint;
  total: number;
}) {
  const share = total > 0 ? Math.round((point.value / total) * 1000) / 10 : 0;
  return (
    <div className="user-chart-tooltip" role="status">
      <strong>{point.label}</strong>
      <span>
        {point.value} {point.value === 1 ? "attempt" : "attempts"}
        {total > 0 ? ` (${share}%)` : ""}
      </span>
    </div>
  );
}

function ChartLegend({
  points,
  total,
  activeLabel,
  onSelect,
}: {
  points: ChartPoint[];
  total: number;
  activeLabel: string | null;
  onSelect: (label: string | null) => void;
}) {
  return (
    <ul className="user-chart-legend">
      {points.map((point) => {
        const isActive = activeLabel === point.label;
        return (
          <li key={point.label}>
            <button
              type="button"
              className={`user-chart-legend-button ${toneClass(point.tone)}${
                isActive ? " is-active" : ""
              }`}
              onMouseEnter={() => onSelect(point.label)}
              onMouseLeave={() => onSelect(null)}
              onFocus={() => onSelect(point.label)}
              onBlur={() => onSelect(null)}
              onClick={() => onSelect(isActive ? null : point.label)}
              aria-pressed={isActive}
            >
              <span>{point.label}</span>
              <strong>{point.value}</strong>
              {total > 0 ? (
                <span className="user-chart-legend-share">
                  {Math.round((point.value / total) * 1000) / 10}%
                </span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function InteractiveBarChart({
  points,
  activeLabel,
  onSelect,
}: {
  points: ChartPoint[];
  activeLabel: string | null;
  onSelect: (label: string | null) => void;
}) {
  const max = chartMaxValue(points);
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const activePoint = points.find((point) => point.label === activeLabel) ?? null;

  return (
    <div className="user-chart-interactive user-chart-bars-wrap">
      {activePoint ? <ChartTooltip point={activePoint} total={total} /> : null}
      <div className="user-chart-bars" role="group" aria-label="Bar chart">
        {points.map((point) => {
          const isActive = activeLabel === point.label;
          const dimmed = activeLabel !== null && !isActive;
          return (
            <div
              key={point.label}
              className={`user-chart-bar-group ${toneClass(point.tone)}${
                isActive ? " is-active" : ""
              }${dimmed ? " is-dimmed" : ""}`}
            >
              <button
                type="button"
                className="user-chart-bar-hit"
                onMouseEnter={() => onSelect(point.label)}
                onMouseLeave={() => onSelect(null)}
                onFocus={() => onSelect(point.label)}
                onBlur={() => onSelect(null)}
                onClick={() => onSelect(isActive ? null : point.label)}
                aria-label={`${point.label}: ${point.value}`}
                aria-pressed={isActive}
              >
                <div className="user-chart-bar-track">
                  <div
                    className={`user-chart-bar-fill ${toneClass(point.tone)}`}
                    style={{ height: `${(point.value / max) * 100}%` }}
                  />
                </div>
              </button>
              <span className="user-chart-bar-value">{point.value}</span>
              <span className="user-chart-bar-label">{point.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InteractiveLineChart({
  points,
  activeLabel,
  onSelect,
}: {
  points: ChartPoint[];
  activeLabel: string | null;
  onSelect: (label: string | null) => void;
}) {
  const width = Math.max(280, points.length * 36);
  const height = 160;
  const padding = { top: 8, bottom: 8 };
  const plotHeight = height - padding.top - padding.bottom;
  const coords = linePointCoords(points, width, plotHeight);
  const adjusted = coords.map((point) => ({
    ...point,
    y: point.y + padding.top,
  }));
  const polyline = adjusted.map((point) => `${point.x},${point.y}`).join(" ");
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const activePoint = adjusted.find((point) => point.label === activeLabel) ?? null;

  return (
    <div className="user-chart-interactive user-chart-line-wrap">
      {activePoint ? <ChartTooltip point={activePoint} total={total} /> : null}
      <svg
        className="user-chart-line-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="group"
        aria-label="Line chart"
      >
        <polyline
          className="user-chart-line-path"
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          points={polyline}
        />
        {adjusted.map((point) => {
          const isActive = activeLabel === point.label;
          const dimmed = activeLabel !== null && !isActive;
          return (
            <g key={point.label} className={dimmed ? "is-dimmed" : undefined}>
              <circle
                className="user-chart-line-hit"
                cx={point.x}
                cy={point.y}
                r={10}
                fill="transparent"
                onMouseEnter={() => onSelect(point.label)}
                onMouseLeave={() => onSelect(null)}
                onClick={() => onSelect(isActive ? null : point.label)}
              />
              <circle
                className={`user-chart-line-dot ${toneClass(point.tone)}${
                  isActive ? " is-active" : ""
                }`}
                cx={point.x}
                cy={point.y}
                r={isActive ? 5 : 3.5}
              />
            </g>
          );
        })}
      </svg>
      <div className="user-chart-line-labels">
        {points.map((point) => (
          <span
            key={point.label}
            className={activeLabel === point.label ? "is-active" : undefined}
          >
            {point.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function InteractivePieChart({
  points,
  activeLabel,
  onSelect,
}: {
  points: ChartPoint[];
  activeLabel: string | null;
  onSelect: (label: string | null) => void;
}) {
  const size = 140;
  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2 - 2;
  const slices = useMemo(() => pieSlices(points, cx, cy, radius), [points]);
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const activePoint = points.find((point) => point.label === activeLabel) ?? null;

  return (
    <div className="user-chart-interactive user-chart-pie-wrap">
      {activePoint ? <ChartTooltip point={activePoint} total={total} /> : null}
      <svg
        className="user-chart-pie-svg"
        viewBox={`0 0 ${size} ${size}`}
        role="group"
        aria-label="Pie chart"
      >
        {slices.map((slice) => {
          const isActive = activeLabel === slice.label;
          const dimmed = activeLabel !== null && !isActive;
          return (
            <path
              key={slice.label}
              className={`user-chart-pie-slice ${toneClass(slice.tone)}${
                isActive ? " is-active" : ""
              }${dimmed ? " is-dimmed" : ""}`}
              d={slice.path}
              fill={pointColor(slice.tone)}
              onMouseEnter={() => onSelect(slice.label)}
              onMouseLeave={() => onSelect(null)}
              onClick={() => onSelect(isActive ? null : slice.label)}
            />
          );
        })}
        <circle
          className="user-chart-pie-hole"
          cx={cx}
          cy={cy}
          r={radius * 0.45}
          fill="var(--bg)"
        />
      </svg>
      <ChartLegend
        points={points}
        total={total}
        activeLabel={activeLabel}
        onSelect={onSelect}
      />
    </div>
  );
}

export default function InteractiveChart({
  points,
  kind,
}: {
  points: ChartPoint[];
  kind: ChartKind;
}) {
  const [activeLabel, setActiveLabel] = useState<string | null>(null);
  const total = points.reduce((sum, point) => sum + point.value, 0);

  if (total === 0) {
    return <p className="user-chart-empty">No data for this chart yet.</p>;
  }

  const onSelect = (label: string | null) => setActiveLabel(label);

  if (kind === "pie") {
    return (
      <InteractivePieChart points={points} activeLabel={activeLabel} onSelect={onSelect} />
    );
  }

  if (kind === "line") {
    return (
      <InteractiveLineChart points={points} activeLabel={activeLabel} onSelect={onSelect} />
    );
  }

  return <InteractiveBarChart points={points} activeLabel={activeLabel} onSelect={onSelect} />;
}
