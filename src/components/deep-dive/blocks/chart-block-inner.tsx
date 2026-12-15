"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export const KNOWVIA_CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

const CHART_TOOLTIP_STYLE = {
  backgroundColor: "var(--popover)",
  borderColor: "var(--border)",
  borderRadius: "var(--radius-md)",
  color: "var(--popover-foreground)",
  fontSize: "12px",
} as const;

const CHART_LEGEND_STYLE = {
  fontSize: "12px",
  color: "var(--fg-secondary)",
} as const;

export interface ChartBlockData {
  chartType: "bar" | "line" | "scatter" | "pie";
  title: string;
  xKey: string;
  yKeys: string[];
  data: Array<Record<string, string | number>>;
  sourceNote?: string;
}

interface ChartBlockInnerProps {
  data: ChartBlockData;
  invalidMessage: string;
}

export function isValidChartData(data: ChartBlockData): boolean {
  if (!Array.isArray(data.data) || data.data.length === 0 || data.data.length > 200) {
    return false;
  }
  if (!Array.isArray(data.yKeys) || data.yKeys.length === 0 || data.yKeys.length > 5) {
    return false;
  }
  return data.data.every((point) => point !== null && typeof point === "object");
}

export function ChartBlockInner({
  data,
  invalidMessage,
}: ChartBlockInnerProps) {
  if (!isValidChartData(data)) {
    return (
      <div className="rounded-lg border border-warning-border bg-warning-soft p-4 text-sm text-warning">
        {invalidMessage}
      </div>
    );
  }

  const primaryYKey = data.yKeys[0] ?? "value";

  return (
    <figure className="rounded-lg border border-border bg-surface p-4 sm:p-5">
      <figcaption className="mb-3 text-h4 text-foreground">
        {data.title}
      </figcaption>

      <div
        className="h-[280px] w-full min-w-0 sm:h-[310px]"
        role="img"
        aria-label={data.title}
      >
        <ResponsiveContainer width="100%" height="100%">
          {data.chartType === "bar" ? (
            <BarChart data={data.data}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                dataKey={data.xKey}
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <YAxis
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={CHART_LEGEND_STYLE} />
              {data.yKeys.map((key, idx) => (
                <Bar
                  key={key}
                  dataKey={key}
                  fill={KNOWVIA_CHART_COLORS[idx % KNOWVIA_CHART_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          ) : data.chartType === "line" ? (
            <LineChart data={data.data}>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                dataKey={data.xKey}
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <YAxis
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={CHART_LEGEND_STYLE} />
              {data.yKeys.map((key, idx) => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  stroke={KNOWVIA_CHART_COLORS[idx % KNOWVIA_CHART_COLORS.length]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              ))}
            </LineChart>
          ) : data.chartType === "scatter" ? (
            <ScatterChart>
              <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
              <XAxis
                type="number"
                dataKey={data.xKey}
                name={data.xKey}
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <YAxis
                type="number"
                dataKey={primaryYKey}
                name={primaryYKey}
                stroke="var(--fg-tertiary)"
                tick={{ fill: "var(--fg-secondary)", fontSize: 12 }}
              />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                cursor={{ strokeDasharray: "3 3" }}
              />
              <Scatter
                name={primaryYKey}
                data={data.data}
                fill={KNOWVIA_CHART_COLORS[0]}
              />
            </ScatterChart>
          ) : (
            <PieChart>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Legend wrapperStyle={CHART_LEGEND_STYLE} />
              <Pie
                data={data.data}
                dataKey={primaryYKey}
                nameKey={data.xKey}
                cx="50%"
                cy="50%"
                outerRadius={96}
              >
                {data.data.map((_entry, idx) => (
                  <Cell
                    key={`cell-${idx}`}
                    fill={KNOWVIA_CHART_COLORS[idx % KNOWVIA_CHART_COLORS.length]}
                  />
                ))}
              </Pie>
            </PieChart>
          )}
        </ResponsiveContainer>
      </div>

      {data.sourceNote ? (
        <p className="text-caption mt-2.5 text-fg-tertiary">
          {data.sourceNote}
        </p>
      ) : null}
    </figure>
  );
}
