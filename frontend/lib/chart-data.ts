import type { LoginAttempt } from "@/lib/api";

export type ChartSource = "login-attempts";
export type ChartKind = "bar" | "pie" | "line";
export type ChartGrouping = "by-day" | "by-hour" | "by-outcome";

export type ChartPoint = {
  label: string;
  value: number;
  tone?: "success" | "failed" | "neutral";
};

export type SavedChart = {
  id: number | string;
  title: string;
  kind: ChartKind;
  grouping: ChartGrouping;
  isPublic: boolean;
  owner?: string;
  points?: ChartPoint[];
  createdAt: string;
};

export function defaultChartTitle(grouping: ChartGrouping, kind: ChartKind): string {
  const groupingLabel =
    grouping === "by-day"
      ? "Attempts by day"
      : grouping === "by-hour"
        ? "Attempts by hour"
        : "Success vs failed";
  const kindLabel = kind === "pie" ? "pie" : kind === "line" ? "trend" : "bar";
  return `${groupingLabel} (${kindLabel})`;
}

export function buildChartPoints(
  attempts: LoginAttempt[],
  grouping: ChartGrouping,
): ChartPoint[] {
  if (grouping === "by-outcome") {
    const success = attempts.filter((a) => a.success).length;
    const failed = attempts.length - success;
    return [
      { label: "Success", value: success, tone: "success" },
      { label: "Failed", value: failed, tone: "failed" },
    ];
  }

  if (grouping === "by-hour") {
    const buckets = Array.from({ length: 24 }, (_, hour) => ({
      label: `${String(hour).padStart(2, "0")}:00`,
      value: 0,
      tone: "neutral" as const,
    }));
    for (const attempt of attempts) {
      const hour = new Date(attempt.timestamp).getUTCHours();
      if (!Number.isNaN(hour) && hour >= 0 && hour < 24) {
        buckets[hour].value += 1;
      }
    }
    return buckets;
  }

  const byDay = new Map<string, number>();
  for (const attempt of attempts) {
    const date = new Date(attempt.timestamp);
    const key = Number.isNaN(date.getTime())
      ? "Unknown"
      : date.toISOString().slice(0, 10);
    byDay.set(key, (byDay.get(key) ?? 0) + 1);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([label, value]) => ({ label, value, tone: "neutral" }));
}

export function chartMaxValue(points: ChartPoint[]): number {
  return Math.max(1, ...points.map((p) => p.value));
}

export function pieGradient(points: ChartPoint[]): string {
  const total = points.reduce((sum, p) => sum + p.value, 0);
  if (total === 0) {
    return "conic-gradient(var(--border) 0deg 360deg)";
  }
  const colors = {
    success: "var(--success)",
    failed: "var(--fail)",
    neutral: "var(--accent)",
  };
  let cursor = 0;
  const stops: string[] = [];
  for (const point of points) {
    if (point.value <= 0) {
      continue;
    }
    const start = (cursor / total) * 360;
    cursor += point.value;
    const end = (cursor / total) * 360;
    const color = colors[point.tone ?? "neutral"];
    stops.push(`${color} ${start}deg ${end}deg`);
  }
  return stops.length ? `conic-gradient(${stops.join(", ")})` : "conic-gradient(var(--border) 0deg 360deg)";
}

export function pointColor(tone?: ChartPoint["tone"]): string {
  if (tone === "success") {
    return "var(--success)";
  }
  if (tone === "failed") {
    return "var(--fail)";
  }
  return "var(--accent)";
}

export function linePointCoords(
  points: ChartPoint[],
  width: number,
  height: number,
): Array<ChartPoint & { x: number; y: number }> {
  if (points.length === 0) {
    return [];
  }
  const max = chartMaxValue(points);
  const step = points.length > 1 ? width / (points.length - 1) : 0;
  return points.map((point, index) => {
    const x = points.length > 1 ? index * step : width / 2;
    const y = height - (point.value / max) * (height - 8) - 4;
    return { ...point, x, y };
  });
}

export function linePolyline(points: ChartPoint[], width: number, height: number): string {
  return linePointCoords(points, width, height)
    .map((point) => `${point.x},${point.y}`)
    .join(" ");
}

export type PieSlice = ChartPoint & {
  path: string;
  percent: number;
};

function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDegrees: number,
): { x: number; y: number } {
  const radians = ((angleDegrees - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

export function pieSlices(
  points: ChartPoint[],
  cx: number,
  cy: number,
  radius: number,
): PieSlice[] {
  const total = points.reduce((sum, point) => sum + point.value, 0);
  if (total === 0) {
    return [];
  }
  let cursor = 0;
  const slices: PieSlice[] = [];
  for (const point of points) {
    if (point.value <= 0) {
      continue;
    }
    const sliceAngle = (point.value / total) * 360;
    const start = polarToCartesian(cx, cy, radius, cursor);
    const end = polarToCartesian(cx, cy, radius, cursor + sliceAngle);
    const largeArc = sliceAngle > 180 ? 1 : 0;
    const path = [
      `M ${cx} ${cy}`,
      `L ${start.x} ${start.y}`,
      `A ${radius} ${radius} 0 ${largeArc} 1 ${end.x} ${end.y}`,
      "Z",
    ].join(" ");
    slices.push({
      ...point,
      path,
      percent: Math.round((point.value / total) * 1000) / 10,
    });
    cursor += sliceAngle;
  }
  return slices;
}
