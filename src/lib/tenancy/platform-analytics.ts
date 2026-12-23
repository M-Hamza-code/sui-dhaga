// Time-series and period-over-period figures for the Stitch Hub console.
//
// Separate from platform-metrics.ts, which answers "what is true right
// now". This module answers "what changed", which needs a window, a
// comparison window, and a value for every day in between — including
// the days nothing happened, because a gap in a chart is a lie about
// the shape of the data.
//
// Reads across tenants by design. Every caller is under /platform,
// behind requirePlatformAdmin().

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** Windows the console offers. Days, not weeks or months: a tailoring shop's rhythm is daily. */
export const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const;
export type RangeKey = keyof typeof RANGE_DAYS;
export const DEFAULT_RANGE: RangeKey = "30d";

export function isRangeKey(value: unknown): value is RangeKey {
  return typeof value === "string" && value in RANGE_DAYS;
}

export interface DayPoint {
  /** ISO date, midnight UTC — the key the chart plots against. */
  date: string;
  orders: number;
  /** Money booked that day: the sum of each order's total, not its balance. */
  revenue: number;
}

export interface Delta {
  current: number;
  previous: number;
  /** Percent change, or null when the previous period was zero — "up from nothing" has no percentage, and rendering one would invent a number. */
  percent: number | null;
}

export interface PlatformTrends {
  range: RangeKey;
  series: DayPoint[];
  orders: Delta;
  revenue: Delta;
  customers: Delta;
  /** Shops that took at least one order inside the window — the honest read on how many tenants are actually alive. */
  activeShops: Delta;
}

interface Row {
  day: Date;
  orders: bigint;
  revenue: string | null;
}

/**
 * Orders and revenue per day across every shop, plus the same figures
 * for the preceding window of equal length so each headline can show
 * what it is up or down against.
 *
 * One raw query per table rather than per day: a 90-day window must not
 * cost 90 round trips. date_trunc groups server-side, and the gaps are
 * filled in afterwards.
 */
export async function loadPlatformTrends(range: RangeKey, shopId?: string): Promise<PlatformTrends> {
  const days = RANGE_DAYS[range];
  const now = new Date();
  const start = startOfUtcDay(addDays(now, -(days - 1)));
  const previousStart = addDays(start, -days);

  // One shop, or the whole platform. Built as a parameterised SQL
  // fragment rather than interpolated text, so the shop id is still a
  // bound value and not part of the statement.
  const scope = shopId ? Prisma.sql`AND "shopId" = ${shopId}` : Prisma.empty;

  const [rows, previousOrders, customerCounts] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT date_trunc('day', "orderDate") AS day,
             COUNT(*)                       AS orders,
             COALESCE(SUM("totalAmount"), 0) AS revenue
      FROM orders
      WHERE "orderDate" >= ${start} ${scope}
      GROUP BY 1
      ORDER BY 1
    `,
    prisma.$queryRaw<{ orders: bigint; revenue: string | null }[]>`
      SELECT COUNT(*) AS orders, COALESCE(SUM("totalAmount"), 0) AS revenue
      FROM orders
      WHERE "orderDate" >= ${previousStart} AND "orderDate" < ${start} ${scope}
    `,
    prisma.$queryRaw<{ current: bigint; previous: bigint }[]>`
      SELECT
        COUNT(*) FILTER (WHERE "createdAt" >= ${start})                                AS current,
        COUNT(*) FILTER (WHERE "createdAt" >= ${previousStart} AND "createdAt" < ${start}) AS previous
      FROM customers
      WHERE "deletedAt" IS NULL ${scope}
    `,
  ]);

  const [shopsNow, shopsBefore] = await Promise.all([
    prisma.order.findMany({
      where: { orderDate: { gte: start }, ...(shopId ? { shopId } : {}) },
      select: { shopId: true },
      distinct: ["shopId"],
    }),
    prisma.order.findMany({
      where: { orderDate: { gte: previousStart, lt: start }, ...(shopId ? { shopId } : {}) },
      select: { shopId: true },
      distinct: ["shopId"],
    }),
  ]);

  const byDay = new Map(rows.map((r) => [startOfUtcDay(r.day).toISOString(), r]));
  const series: DayPoint[] = [];
  for (let i = 0; i < days; i++) {
    // Every day in the window gets a point, including the empty ones.
    // Plotting only the days with orders would draw a line that implies
    // activity on the days between them.
    const date = startOfUtcDay(addDays(start, i)).toISOString();
    const row = byDay.get(date);
    series.push({ date, orders: Number(row?.orders ?? 0), revenue: Number(row?.revenue ?? 0) });
  }

  const prev = previousOrders[0] ?? { orders: 0n, revenue: "0" };
  const custs = customerCounts[0] ?? { current: 0n, previous: 0n };

  return {
    range,
    series,
    orders: delta(series.reduce((n, d) => n + d.orders, 0), Number(prev.orders)),
    revenue: delta(series.reduce((n, d) => n + d.revenue, 0), Number(prev.revenue ?? 0)),
    customers: delta(Number(custs.current), Number(custs.previous)),
    activeShops: delta(shopsNow.length, shopsBefore.length),
  };
}

function delta(current: number, previous: number): Delta {
  return { current, previous, percent: previous === 0 ? null : ((current - previous) / previous) * 100 };
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function startOfUtcDay(date: Date): Date {
  const next = new Date(date);
  next.setUTCHours(0, 0, 0, 0);
  return next;
}
