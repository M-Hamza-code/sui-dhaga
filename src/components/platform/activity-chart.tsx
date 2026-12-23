"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DayPoint } from "@/lib/tenancy/platform-analytics";

// Platform activity over the selected window.
//
// Two series that share an x-axis but not a scale — order COUNT is a
// handful, order VALUE is thousands of rupees — so they are never drawn
// together. A toggle switches which one is plotted, rather than a dual
// y-axis, which is the usual way this gets done and the usual way it
// gets misread: two lines on two scales can be made to cross wherever
// the axis bounds happen to fall.
//
// Client component because it is interactive and recharts measures the
// DOM; the data itself is computed on the server and passed in whole.

type Metric = "orders" | "revenue";

export function ActivityChart({
  series,
  currency,
  scope = "every shop",
}: {
  series: DayPoint[];
  currency: string;
  /** What the series covers, named in the subtitle. The shop detail page passes its own name; the console leaves the default. */
  scope?: string;
}) {
  const [metric, setMetric] = useState<Metric>("orders");

  const isMoney = metric === "revenue";
  const empty = series.every((d) => d[metric] === 0);

  return (
    <section className="rounded-lg border border-console-line bg-console-surface">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-console-line px-5 py-4">
        <div>
          <h2 className="text-sm font-medium text-console-text">Activity</h2>
          <p className="mt-0.5 text-xs text-console-faint">
            {isMoney ? "Value of orders booked, per day" : "Orders taken, per day"} — {scope}
          </p>
        </div>

        <div role="group" aria-label="Metric" className="flex rounded-md border border-console-line bg-console-bg p-0.5">
          <MetricTab active={metric === "orders"} onClick={() => setMetric("orders")}>
            Orders
          </MetricTab>
          <MetricTab active={metric === "revenue"} onClick={() => setMetric("revenue")}>
            Value
          </MetricTab>
        </div>
      </header>

      <div className="px-2 pb-3 pt-5">
        {empty ? (
          // A flat line along zero looks like a rendering failure. Say
          // plainly that there was nothing, which is a real and normal
          // answer for a platform with one shop on it.
          //
          // Deliberately NOT the chart's own 260px: holding full height
          // for a single sentence left a third of the page as a void,
          // and nothing is gained by reserving space for a chart that
          // cannot appear without a reload anyway — both metrics come
          // from the same orders, so if one window is empty the other
          // is too, and the toggle cannot make this box jump.
          <div className="flex h-[132px] flex-col items-center justify-center gap-1 text-center">
            <p className="text-sm text-console-muted">No orders in this period.</p>
            <p className="text-xs text-console-faint">Try a longer window, or check back once the shop starts trading.</p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={series} margin={{ top: 4, right: 16, bottom: 0, left: 4 }}>
              <defs>
                <linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6E93D6" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="#6E93D6" stopOpacity={0} />
                </linearGradient>
              </defs>

              {/* Horizontal rules only: vertical ones add ink without
                  helping anyone read a value off the y-axis. */}
              <CartesianGrid stroke="#26262A" strokeDasharray="3 3" vertical={false} />

              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                stroke="#26262A"
                tick={{ fill: "#71717A", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
              />
              <YAxis
                width={isMoney ? 64 : 34}
                tickFormatter={(v: number) => (isMoney ? compactMoney(v) : String(v))}
                stroke="#26262A"
                tick={{ fill: "#71717A", fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ stroke: "#3A3A41", strokeWidth: 1 }}
                content={(props) => <ChartTooltip {...props} isMoney={isMoney} currency={currency} />}
              />
              <Area
                type="monotone"
                dataKey={metric}
                stroke="#6E93D6"
                strokeWidth={2}
                fill="url(#activityFill)"
                // A dot per day turns a 90-day window into noise; the
                // hovered point still gets one.
                dot={false}
                activeDot={{ r: 4, fill: "#6E93D6", stroke: "#0A0A0B", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}

function MetricTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-sm px-3 py-1 text-xs font-medium transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent ${
        active ? "bg-console-raised text-console-text" : "text-console-faint hover:text-console-muted"
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Recharts hands `content` a props bag that does not line up with its
 * own exported TooltipProps generic, so this declares the three fields
 * it actually uses instead of fighting the library's types.
 */
interface ChartTooltipProps {
  active?: boolean;
  // Recharts types a payload entry's `value` as string | number |
  // array, because a tooltip can serve any chart. Ours is always a
  // number, so it is read as unknown and coerced once, here.
  payload?: { value?: unknown }[];
  label?: string | number;
  isMoney: boolean;
  currency: string;
}

function ChartTooltip({ active, payload, label, isMoney, currency }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const value = Number(payload[0].value ?? 0);
  return (
    <div className="rounded-md border border-console-edge bg-console-raised px-3 py-2 shadow-lg">
      <p className="text-[11px] text-console-faint">{longDate(String(label))}</p>
      <p className="mt-0.5 text-sm font-medium tabular-nums text-console-text">
        {isMoney ? `${currency} ${value.toLocaleString()}` : `${value} order${value === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** 12,400 -> "12.4k". Keeps the y-axis from eating a quarter of the chart's width. */
function compactMoney(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}m`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 0 : 1)}k`;
  return String(value);
}
