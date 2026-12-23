import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { SectionCard } from "@/components/ui/section-card";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { formatDate, formatMoney, formatOrderNumber, formatRelativeTime } from "@/lib/format";
import { getTodayRange } from "@/lib/date-range";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Dashboard · Sui Dhaga".
export const metadata: Metadata = { title: "Dashboard" };

// Step 46 — the real Dashboard, replacing the Step 45 placeholder.
// /dashboard remains S1 Search/Home, completely untouched, at its own
// URL — this is a separate screen.
//
// Every number here is a real, existing Prisma query — the same
// where-clauses dashboard's old bottom-strip logic and the Order
// Board's own tab counts already use (copied, not imported, per the
// "smallest safe change" rule: neither of those working files is
// touched to extract a shared helper). No schema change, no new
// business logic, nothing fabricated.
//
// Recent Orders is the deliberate fix for the Step 43 finding: a
// freshly-created order (status NEW, delivery date ~7 days out) doesn't
// satisfy any of the Order Board's three tabs by design — this section
// shows every recent order regardless of status/date, newest first, so
// it's immediately findable right after being saved.
export default async function OverviewPage() {
  const session = await getSession();
  if (!session) {
    return null;
  }
  // Multi-tenancy — every query on this page is scoped to this one
  // shop. A dashboard that silently aggregated across tenants would be
  // the most visible possible leak: another shop's revenue and order
  // counts on this shop's home screen.
  const shopId = await requireShopId();

  const { start: todayStart, end: todayEnd } = getTodayRange();

  const [dueTodayCount, overdueCount, readyCount, outstandingResult, shopSettings, recentOrders, recentCustomers] =
    await Promise.all([
      // Same where-clause as dashboard/page.tsx's existing bottom strip.
      prisma.order.count({
        where: { shopId, deliveryDate: { gte: todayStart, lt: todayEnd }, status: { not: "DELIVERED" } },
      }),
      // Same where-clause as dashboard/page.tsx's existing bottom strip.
      prisma.order.count({
        where: { shopId, deliveryDate: { lt: todayStart }, status: { not: "DELIVERED" } },
      }),
      // Same where-clause as the Order Board's own Ready tab count.
      prisma.order.count({ where: { shopId, status: "READY" } }),
      // Same where-clause as dashboard/page.tsx's existing bottom strip.
      // Step 63 — Delivered orders excluded (their balance still exists
      // on the order row, just no longer counted here).
      prisma.order.aggregate({
        where: { shopId, balanceAmount: { gt: 0 }, status: { not: "DELIVERED" } },
        _sum: { balanceAmount: true },
      }),
      prisma.shopSettings.findUnique({ where: { shopId } }),
      prisma.order.findMany({
        where: { shopId },
        orderBy: { createdAt: "desc" },
        take: 8,
        select: {
          id: true,
          orderNumber: true,
          customerId: true,
          status: true,
          deliveryDate: true,
          balanceAmount: true,
          customer: { select: { name: true } },
        },
      }),
      prisma.customer.findMany({
        where: { shopId, deletedAt: null },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, name: true, phonePrimary: true, createdAt: true },
      }),
    ]);

  const outstandingTotal = outstandingResult._sum.balanceAmount ?? 0;
  const shopName = shopSettings?.name || en.app.name;
  // Same check the Settings page makes. Surfaced here as well because
  // Settings is the one screen a shop has no reason to open on its own —
  // without this, the gap is only discovered when a customer is handed a
  // receipt with no phone number on it. This page already reads
  // shopSettings for the greeting above, so it costs no extra query.
  const needsShopDetails = !shopSettings?.name?.trim() || !shopSettings?.phone?.trim();

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.dashboard.heading} />

      <PageContainer size="xl">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-2xl font-semibold tracking-tight text-graphite">
            {en.dashboard.welcomeTemplate.replace("{shop}", shopName)}
          </h1>
          <span className="tabular-nums text-sm text-graphite/50">{formatDate(new Date())}</span>
        </div>

        {needsShopDetails && (
          // A prompt, not an alarm. Filled amber with a full border made
          // the least urgent thing on the page the loudest — it outranked
          // the overdue count sitting right beneath it. A left accent
          // carries the same meaning at a fraction of the volume, and the
          // action reads as the link it is.
          <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-l-2 border-amber bg-amber/[0.07] py-2.5 pl-4 pr-3">
            <p className="text-sm text-graphite/80">{en.dashboard.setupNeeded}</p>
            <Link
              href="/settings?view=profile"
              className="whitespace-nowrap text-sm font-medium text-indigo underline-offset-4 transition hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1"
            >
              {en.dashboard.setupNeededAction}
            </Link>
          </div>
        )}

        {/* Stats — same four numbers already shown on S1's bottom strip
            (Due today/Overdue/Outstanding) plus Ready (Order Board's own
            count), just given real visual presence here.
            Step 47 — each card now links to its corresponding Order Board
            view via the board's existing `?tab=` mechanism. Outstanding
            links to a new `outstanding` tab added to the Order Board in
            this same step (see src/app/orders/page.tsx), scoped with the
            exact same balanceAmount > 0 filter this card's own number
            already uses — so the destination always matches what's shown
            here. */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label={en.search.dueToday} value={dueTodayCount} href="/orders?tab=due-today" />
          <StatCard
            label={en.search.overdue}
            value={overdueCount}
            tone={overdueCount > 0 ? "attention" : "neutral"}
            href="/orders?tab=overdue"
          />
          <StatCard
            label={en.search.outstanding}
            value={formatMoney(outstandingTotal)}
            tone={Number(outstandingTotal) > 0 ? "attention" : "neutral"}
            href="/orders?tab=outstanding"
          />
          <StatCard
            label={en.orderBoard.tabReady}
            value={readyCount}
            tone={readyCount > 0 ? "positive" : "neutral"}
            href="/orders?tab=ready"
          />
        </div>

        {/* The shop's three ways in, ranked.
            They were three buttons of identical weight, which made the
            reader choose between them every time instead of recognising
            the one they almost always want. Taking an order IS the job;
            it leads. Adding a customer without an order is a real but
            secondary case. Searching is navigation, not an action, so it
            reads as a link. */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/customers/new/order"
            className="rounded-sm bg-indigo px-5 py-2.5 text-sm font-medium text-white shadow-[0_1px_2px_rgba(31,58,99,0.3)] transition hover:bg-indigo-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-2"
          >
            {en.search.newCustomer}
          </Link>
          <Link
            href="/customers/new"
            className="rounded-sm border border-rule bg-card px-4 py-2.5 text-sm text-graphite transition hover:border-indigo/45 hover:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1"
          >
            {en.search.newCustomerOnly}
          </Link>
          <Link
            href="/dashboard"
            className="rounded-sm px-2 py-2.5 text-sm text-indigo underline-offset-4 transition hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1"
          >
            {en.dashboard.quickActionSearch}
          </Link>
        </div>

        {/* Recent activity — two columns, matching S2's own established
            "wider list + narrower list" grid convention. */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
          <SectionCard
            title={en.dashboard.recentOrders}
            action={
              <Link href="/orders" className="text-xs font-medium text-indigo hover:underline">
                {en.dashboard.viewOrderBoard}
              </Link>
            }
          >
            {recentOrders.length === 0 ? (
              <p className="text-sm text-graphite/50">{en.dashboard.recentOrdersEmpty}</p>
            ) : (
              <ul className="divide-y divide-rule/60">
                {recentOrders.map((order) => (
                  <li key={order.id}>
                    <Link
                      href={`/customers/${order.customerId}/orders/${order.id}`}
                      className="flex items-center gap-3 py-2.5 text-sm transition hover:bg-paper"
                    >
                      {/* A bare red "1" read as an error marker, not as
                          an order number. The hash says what it is, and
                          graphite keeps ink reserved for things the
                          reader is meant to act on. */}
                      <span className="w-12 flex-none tabular-nums font-semibold text-graphite/70">
                        <span aria-hidden="true" className="text-graphite/35">#</span>
                        {formatOrderNumber(order.orderNumber)}
                      </span>
                      <span className="min-w-[7rem] flex-1 truncate text-graphite">{order.customer.name}</span>
                      <span className="hidden flex-none tabular-nums text-graphite/60 sm:inline">
                        {order.deliveryDate ? formatDate(order.deliveryDate) : "—"}
                      </span>
                      <span
                        className={`w-24 flex-none text-right tabular-nums ${
                          Number(order.balanceAmount) > 0 ? "text-amber" : "text-graphite/40"
                        }`}
                      >
                        {Number(order.balanceAmount) > 0 ? formatMoney(order.balanceAmount) : en.dashboard.noBalance}
                      </span>
                      <span className="flex-none">
                        <StatusBadge status={order.status} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={en.dashboard.recentCustomers}>
            {recentCustomers.length === 0 ? (
              <p className="text-sm text-graphite/50">{en.dashboard.recentCustomersEmpty}</p>
            ) : (
              <ul className="divide-y divide-rule/60">
                {recentCustomers.map((customer) => (
                  <li key={customer.id}>
                    <Link
                      href={`/customers/${customer.id}`}
                      className="block py-2.5 text-sm transition hover:bg-paper"
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 truncate font-medium text-graphite">{customer.name}</span>
                        <span className="flex-none text-xs text-graphite/50">{formatRelativeTime(customer.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 block tabular-nums text-xs text-graphite/60">{customer.phonePrimary}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      </PageContainer>
    </main>
  );
}
