import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { formatMoney } from "@/lib/format";
import { listShopSummaries, totalsFrom } from "@/lib/tenancy/platform-metrics";
import { DEFAULT_RANGE, RANGE_DAYS, isRangeKey, loadPlatformTrends } from "@/lib/tenancy/platform-analytics";
import { ActivityChart } from "@/components/platform/activity-chart";
import { KpiCard } from "@/components/platform/kpi-card";
import { RangeTabs } from "@/components/platform/range-tabs";
import { ShopsTable } from "@/components/platform/shops-table";

export const metadata: Metadata = { title: "Overview · Stitch Hub" };

// The console's home.
//
// It answers four questions in the order an operator actually asks
// them: is the platform growing, what does that look like over time,
// which shops make it up, and is any one of them in trouble.
//
// The first version showed four live totals and a grid of cards. Both
// were true and neither was useful. A total with nothing beside it says
// nothing about direction — "1 order" is either a launch or a collapse,
// and the number alone cannot tell you which. And cards cannot be
// scanned: each repeats its own labels, so the eye has no column to run
// down and compare. Every figure here is now measured over a window
// with the previous window next to it, and the shops are a table.
export default async function PlatformOverviewPage({
  searchParams,
}: {
  searchParams: { range?: string };
}) {
  const range = isRangeKey(searchParams?.range) ? searchParams.range : DEFAULT_RANGE;

  const [shops, trends] = await Promise.all([listShopSummaries(), loadPlatformTrends(range)]);
  const totals = totalsFrom(shops);
  const rangeLabel = `${RANGE_DAYS[range]} days`;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-console-text">Overview</h1>
          <p className="mt-1 text-sm text-console-faint">
            {totals.activeShops} active {totals.activeShops === 1 ? "shop" : "shops"} · last {rangeLabel}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <RangeTabs active={range} />
          <Link
            href="/platform/shops/new"
            className="inline-flex items-center gap-1.5 rounded-md bg-console-accent px-3.5 py-2 text-xs font-semibold text-console-bg transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent focus-visible:ring-offset-2 focus-visible:ring-offset-console-bg"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New shop
          </Link>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Orders" value={trends.orders.current.toLocaleString()} delta={trends.orders} rangeLabel={rangeLabel} />
        <KpiCard label="Order value" value={formatMoney(trends.revenue.current)} delta={trends.revenue} rangeLabel={rangeLabel} />
        <KpiCard label="New customers" value={trends.customers.current.toLocaleString()} delta={trends.customers} rangeLabel={rangeLabel} />
        {/* Counts shops that TOOK AN ORDER in the window — which is not
            the same as shops that are not suspended, and showing both
            as "active" made the header and this card contradict each
            other. A suspended shop that traded earlier in the window
            still counts here, correctly: it did the business. */}
        <KpiCard
          label="Shops with orders"
          value={`${trends.activeShops.current} of ${totals.shops}`}
          delta={trends.activeShops}
          rangeLabel={rangeLabel}
        />
      </div>

      <div className="mt-5">
        <ActivityChart series={trends.series} currency="Rs." />
      </div>

      {/* Outstanding is platform-wide and current, never windowed: money
          owed does not belong to a date range, it is simply owed. */}
      {totals.outstanding > 0 && (
        <p className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-console-line bg-console-surface px-5 py-3.5 text-sm text-console-muted">
          <span className="font-medium tabular-nums text-console-amber">{formatMoney(totals.outstanding)}</span>
          outstanding across every shop, on {totals.orders.toLocaleString()} orders to date.
        </p>
      )}

      <div className="mt-5">{shops.length === 0 ? <EmptyConsole /> : <ShopsTable shops={shops} />}</div>
    </>
  );
}

function EmptyConsole() {
  return (
    <div className="rounded-lg border border-dashed border-console-line bg-console-surface px-6 py-16 text-center">
      <h2 className="text-sm font-medium text-console-text">No shops yet</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-console-faint">
        A shop is a tailoring business with its own customers, orders and staff. Nothing is shared between them.
      </p>
      <Link
        href="/platform/shops/new"
        className="mt-6 inline-flex items-center gap-1.5 rounded-md bg-console-accent px-4 py-2 text-xs font-semibold text-console-bg transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-console-accent"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        Add the first shop
      </Link>
    </div>
  );
}
