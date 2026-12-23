import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { ShopUrl } from "@/components/platform/shop-url";
import { requirePlatformAdmin } from "@/lib/tenancy/platform-auth";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { ShopStateControl } from "@/components/platform/shop-state-control";
import { ShopStateBadge } from "@/components/platform/shop-state-badge";
import { ActivityChart } from "@/components/platform/activity-chart";
import { KpiCard } from "@/components/platform/kpi-card";
import { RangeTabs } from "@/components/platform/range-tabs";
import { DEFAULT_RANGE, RANGE_DAYS, isRangeKey, loadPlatformTrends } from "@/lib/tenancy/platform-analytics";

export const metadata: Metadata = { title: "Shop · Stitch Hub" };

// One shop, as the platform sees it.
//
// Scope is deliberately narrow: who can sign in, how much is in there,
// and whether the shop is live. It does NOT list customers or orders.
// An operator console able to read a tailor's customer book would make
// every tenant's privacy depend on operator discipline, and the whole
// point of the tenancy work was to stop relying on that.
export default async function PlatformShopPage({
  params,
  searchParams,
}: {
  params: { shopId: string };
  searchParams: { range?: string };
}) {
  await requirePlatformAdmin();
  const range = isRangeKey(searchParams?.range) ? searchParams.range : DEFAULT_RANGE;

  const shop = await prisma.shop.findUnique({
    where: { id: params.shopId },
    include: {
      settings: true,
      users: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, role: true, createdAt: true } },
    },
  });
  if (!shop) notFound();

  const [customerCount, orderCount, openOrders, lastOrder, designOptionCount, trends] = await Promise.all([
    prisma.customer.count({ where: { shopId: shop.id, deletedAt: null } }),
    prisma.order.count({ where: { shopId: shop.id } }),
    prisma.order.aggregate({
      where: { shopId: shop.id, status: { not: "DELIVERED" } },
      _count: { _all: true },
      _sum: { balanceAmount: true },
    }),
    prisma.order.findFirst({ where: { shopId: shop.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.designOption.count({ where: { shopId: shop.id, isActive: true } }),
    // The same trend machinery the console's overview uses, scoped to
    // this one shop — an operator asking "how is this business doing?"
    // needs the shape over time, not just today's totals.
    loadPlatformTrends(range, params.shopId),
  ]);

  const outstanding = Number(openOrders._sum.balanceAmount ?? 0);
  const rangeLabel = `${RANGE_DAYS[range]} days`;

  return (
    <>
      <Button href="/platform" tone="console" variant="ghost" size="sm" className="-ml-3">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Overview
      </Button>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight text-console-text">{shop.name}</h1>
            <ShopStateBadge isActive={shop.isActive} />
          </div>
          <p className="mt-1 text-xs text-console-faint">
            Customer codes <span className="font-mono text-console-muted">{shop.codePrefix}-000001</span> · added{" "}
            {formatDate(shop.createdAt)}
          </p>
          <div className="mt-3">
            <ShopUrl slug={shop.slug} />
          </div>
        </div>
        <ShopStateControl shopId={shop.id} shopName={shop.name} isActive={shop.isActive} />
      </div>

      {!shop.isActive && (
        <p className="mt-5 rounded-sm border border-console-amber/30 bg-console-amber/10 px-4 py-3 text-sm text-console-amber">
          This shop is suspended. Its staff cannot sign in. Nothing has been deleted — restoring the shop returns it
          exactly as it was.
        </p>
      )}

      <div className="mt-7 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-console-text">Performance</h2>
        <RangeTabs active={range} />
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Orders" value={trends.orders.current.toLocaleString()} delta={trends.orders} rangeLabel={rangeLabel} />
        <KpiCard label="Order value" value={formatMoney(trends.revenue.current)} delta={trends.revenue} rangeLabel={rangeLabel} />
        <KpiCard label="New customers" value={trends.customers.current.toLocaleString()} delta={trends.customers} rangeLabel={rangeLabel} />
        {/* No delta: outstanding is a running balance, not a windowed
            figure, so there is no previous period it could be compared
            against. */}
        <KpiCard
          label="Outstanding"
          value={formatMoney(outstanding)}
          rangeLabel={rangeLabel}
          footnote={`across ${openOrders._count._all} open ${openOrders._count._all === 1 ? "order" : "orders"}`}
        />
      </div>

      <div className="mt-5">
        <ActivityChart series={trends.series} currency="Rs." scope={shop.name} />
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-console-line bg-console-line sm:grid-cols-4">
        <Lifetime label="Customers" value={customerCount.toLocaleString()} />
        <Lifetime label="Orders, all time" value={orderCount.toLocaleString()} />
        <Lifetime label="Open now" value={openOrders._count._all.toLocaleString()} />
        <Lifetime label="Last order" value={lastOrder ? formatDate(lastOrder.createdAt) : "None"} dim={!lastOrder} />
      </dl>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Accounts" hint="Everyone who can sign in to this shop.">
          <ul className="divide-y divide-console-line">
            {shop.users.map((user) => (
              <li key={user.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-sm text-console-text">{user.name}</p>
                  <p className="truncate text-xs text-console-faint">{user.email}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-console-muted">{user.role}</p>
                  <p className="text-[11px] text-console-faint">since {formatDate(user.createdAt)}</p>
                </div>
              </li>
            ))}
            {shop.users.length === 0 && (
              // Only reachable if an account was removed directly in the
              // database — the console always creates a shop with one.
              <li className="py-3 text-sm text-console-amber">
                No accounts. Nobody can sign in to this shop.
              </li>
            )}
          </ul>
        </Panel>

        <Panel title="Shop settings" hint="Filled in by the shop itself, on its own Settings screen.">
          {shop.settings ? (
            <dl className="space-y-3">
              <Row label="Name on receipts" value={shop.settings.name || "—"} />
              <Row label="Phone" value={shop.settings.phone || "—"} />
              <Row label="Address" value={shop.settings.address || "—"} />
              <Row label="Design options" value={`${designOptionCount} active`} />
              <Row label="Restores applied" value={String(shop.settings.restoreGeneration)} />
              <Row label="Last changed" value={formatDateTime(shop.settings.updatedAt)} />
            </dl>
          ) : (
            <p className="text-sm text-console-faint">
              This shop has not saved its settings yet. Its receipts will print without a shop name or phone number
              until it does.
            </p>
          )}
        </Panel>
      </div>
    </>
  );
}

/** A lifetime total — no window, no delta. Deliberately quieter than the trend cards above it. */
function Lifetime({ label, value, dim = false }: { label: string; value: string; dim?: boolean }) {
  return (
    <div className="bg-console-surface px-5 py-3.5">
      <dt className="text-xs text-console-faint">{label}</dt>
      <dd className={`mt-1 truncate text-base font-medium tabular-nums ${dim ? "text-console-faint" : "text-console-muted"}`}>
        {value}
      </dd>
    </div>
  );
}

function Panel({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-console-line bg-console-surface p-5">
      <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-console-text">{title}</h2>
      <p className="mt-1 text-xs text-console-faint">{hint}</p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <dt className="text-xs text-console-faint">{label}</dt>
      <dd className="min-w-0 truncate text-sm text-console-text">{value}</dd>
    </div>
  );
}
