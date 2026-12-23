import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { PageHeader } from "@/components/page-header";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { OrderBoardTable } from "@/components/orders/order-board-table";
import { getTodayRange } from "@/lib/date-range";
import { en } from "@/lib/locale";
import type { Metadata } from "next";

type Tab = "all" | "new" | "overdue" | "due-today" | "stitching" | "ready" | "outstanding" | "delivered";
// Step 47 — "outstanding" added as a 4th recognized value so the
// Dashboard's Outstanding stat card has somewhere safe to link to. It is
// deliberately NOT part of the default-tab-selection fallback below (see
// `activeTab`), so visiting /orders with no ?tab= param is unaffected —
// the original 3-way overdue → due-today → ready fallback is unchanged.
//
// Step 50 — "new" and "delivered" added the same way: two more
// recognized ?tab= values, each with its own count/where-clause below,
// neither touching the existing fallback (still only ever
// overdue/due-today/ready — see `activeTab`).
// "all" (added alongside the S1 idle-list change) is the one tab with
// no filter at all — every order regardless of status or date. It
// exists because S1 Search/Home used to carry that view as its own
// "All Orders" list, which made that screen show ORDERS when idle and
// CUSTOMERS when searching; the list moved here, where orders live, and
// S1's idle state became a customer list to match its search results.
// Like "outstanding"/"new"/"delivered" before it, this is deliberately
// NOT part of the default-tab fallback below — visiting /orders with no
// ?tab= param behaves exactly as it did before this tab existed.
// "stitching" is the STITCHING status's own tab, added the same way as
// "new"/"delivered" — not part of the default-tab fallback either.
const TABS: Tab[] = ["all", "new", "overdue", "due-today", "stitching", "ready", "outstanding", "delivered"];

// Page title for the browser tab / history entry (and, on the print
// routes, the browser's own printed page header). The root layout's
// metadata.title template turns this into "Order Board · Sui Dhaga".
export const metadata: Metadata = { title: "Order Board" };

// S4 Order Board (Step 15) — real data, replacing the Step 10 placeholder.
// Three tabs (design brief §8): Due today / Overdue / Ready. Tab state
// lives in the URL (?tab=...), not client state — a plain server-rendered
// page with real <Link> tabs, so it needs no client JS to work and stays
// keyboard/back-button friendly. middleware.ts already blocks
// unauthenticated requests before this ever renders; the null fallback
// below is the same defensive-only guard every other page in the app uses
// (see dashboard/page.tsx).
//
// Step 49 — presentation-only redesign. The ?tab= URL mechanism, the
// four counts, the `where` clause per tab, and the default-tab fallback
// (still only ever overdue/due-today/ready — never outstanding, unchanged
// since Step 47) are byte-for-byte the same. What changed: the tab row is
// now a proper toolbar card sitting flush above the table (instead of a
// bare underline row), each tab's count badge carries a real tone —
// amber for the two attention/financial tabs (Overdue, Outstanding),
// success/green for Ready, neutral for Due Today — matching the same
// color rules the Dashboard's own stat cards already use, and the active
// tab reads more clearly (filled pill, not just an underline).
export default async function OrderBoardPage({ searchParams }: { searchParams: { tab?: string } }) {
  const session = await getSession();
  if (!session) {
    return null;
  }
  const shopId = await requireShopId();

  const { start: todayStart, end: todayEnd } = getTodayRange();

  // Cheap counts for every tab up front — used both to pick a sensible
  // default tab and to show a count badge on each tab, without fetching
  // full row data for tabs that aren't even showing.
  const [allCount, newCount, overdueCount, dueTodayCount, stitchingCount, readyCount, outstandingCount, deliveredCount] = await Promise.all([
    // "All" means every order IN THIS SHOP — the tab's own meaning is
    // unchanged, the table is simply no longer the whole table.
    prisma.order.count({ where: { shopId } }),
    // Step 50 — exact same status/database value as everywhere else
    // (order-options.ts's OrderStatus enum) — no new status introduced.
    prisma.order.count({ where: { shopId, status: "NEW" } }),
    prisma.order.count({ where: { shopId, deliveryDate: { lt: todayStart }, status: { not: "DELIVERED" } } }),
    prisma.order.count({ where: { shopId, deliveryDate: { gte: todayStart, lt: todayEnd }, status: { not: "DELIVERED" } } }),
    prisma.order.count({ where: { shopId, status: "STITCHING" } }),
    prisma.order.count({ where: { shopId, status: "READY" } }),
    // Step 47 — same where-clause as the Dashboard's own Outstanding
    // aggregate (src/app/overview/page.tsx), so this tab's contents
    // always match what that stat card shows. Step 63 — both now also
    // exclude Delivered orders.
    prisma.order.count({ where: { shopId, balanceAmount: { gt: 0 }, status: { not: "DELIVERED" } } }),
    // Step 50 — same rationale as `newCount`.
    prisma.order.count({ where: { shopId, status: "DELIVERED" } }),
  ]);

  const requested = searchParams?.tab;
  const activeTab: Tab = TABS.includes(requested as Tab)
    ? (requested as Tab)
    : // Sensible shop-workflow default (§2): overdue work is the most
      // urgent thing on the counter, then what's due today, then — if
      // nothing is even due — whatever's finished and waiting for pickup.
      // Step 50 — "new" and "delivered" are deliberately NOT part of this
      // fallback chain; visiting /orders with no ?tab= param behaves
      // exactly as it did before these two tabs existed.
      overdueCount > 0
      ? "overdue"
      : dueTodayCount > 0
        ? "due-today"
        : "ready";

  const where =
    activeTab === "all"
      ? {}
      : activeTab === "new"
      ? { status: "NEW" as const }
      : activeTab === "overdue"
        ? { deliveryDate: { lt: todayStart }, status: { not: "DELIVERED" as const } }
        : activeTab === "due-today"
          ? { deliveryDate: { gte: todayStart, lt: todayEnd }, status: { not: "DELIVERED" as const } }
          : activeTab === "stitching"
          ? { status: "STITCHING" as const }
          : activeTab === "outstanding"
            ? { balanceAmount: { gt: 0 }, status: { not: "DELIVERED" as const } }
            : activeTab === "delivered"
              ? { status: "DELIVERED" as const }
              : { status: "READY" as const };

  const orders = await prisma.order.findMany({
    // The per-tab `where` above is combined with the tenant scope here,
    // in one place, so a new tab cannot be added without it.
    where: { ...where, shopId },
    orderBy: { deliveryDate: "asc" },
    select: {
      id: true,
      orderNumber: true,
      customerId: true,
      deliveryDate: true,
      balanceAmount: true,
      status: true,
      customer: { select: { name: true, phonePrimary: true } },
      _count: { select: { items: true } },
    },
  });

  const emptyTitle =
    activeTab === "all"
      ? en.orderBoard.emptyAllTitle
      : activeTab === "new"
      ? en.orderBoard.emptyNewTitle
      : activeTab === "overdue"
        ? en.orderBoard.emptyOverdueTitle
        : activeTab === "due-today"
          ? en.orderBoard.emptyDueTodayTitle
          : activeTab === "stitching"
          ? en.orderBoard.emptyStitchingTitle
          : activeTab === "outstanding"
            ? en.orderBoard.emptyOutstandingTitle
            : activeTab === "delivered"
              ? en.orderBoard.emptyDeliveredTitle
              : en.orderBoard.emptyReadyTitle;

  return (
    <main className="min-h-screen bg-paper">
      <PageHeader title={en.nav.orderBoard} />

      <PageContainer size="xl">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.nav.orderBoard}</h1>

        {/* One scrolling row, never a wrapping block. Eight tabs in a
            `flex-wrap` container reflowed into two or three ragged rows
            at anything under a wide desktop, which changed the height of
            the toolbar as the window moved and buried the active tab in
            the middle of a pile. A single row that scrolls keeps the
            order of the tabs meaningful — the shop's workflow reads left
            to right — and keeps the table in the same place on screen.
            `-mx-*`/`px-*` let the scrolled content run to the edge of
            the viewport on a phone instead of being clipped inside a
            card's padding. */}
        <div className="-mx-4 mt-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex min-w-full gap-1 rounded-md border border-rule bg-card p-1 shadow-sm">
          <TabLink tab="all" activeTab={activeTab} label={en.orderBoard.tabAll} count={allCount} tone="neutral" />
          <TabLink tab="new" activeTab={activeTab} label={en.orderBoard.tabNew} count={newCount} tone="neutral" />
          <TabLink tab="overdue" activeTab={activeTab} label={en.search.overdue} count={overdueCount} tone="attention" />
          <TabLink tab="due-today" activeTab={activeTab} label={en.search.dueToday} count={dueTodayCount} tone="neutral" />
          <TabLink tab="stitching" activeTab={activeTab} label={en.orderBoard.tabStitching} count={stitchingCount} tone="neutral" />
          <TabLink tab="ready" activeTab={activeTab} label={en.orderBoard.tabReady} count={readyCount} tone="success" />
          <TabLink tab="outstanding" activeTab={activeTab} label={en.orderBoard.tabOutstanding} count={outstandingCount} tone="attention" />
            <TabLink tab="delivered" activeTab={activeTab} label={en.orderBoard.tabDelivered} count={deliveredCount} tone="success" />
          </div>
        </div>

        <div className="mt-4">
          {orders.length === 0 ? (
            <EmptyState title={emptyTitle} description={en.orderBoard.emptyHint} />
          ) : (
            <OrderBoardTable orders={orders} todayStart={todayStart} redirectTo={`/orders?tab=${activeTab}`} />
          )}
        </div>
      </PageContainer>
    </main>
  );
}

// Step 49 — `tone` replaces the old boolean `attention` flag with the
// three tone meanings actually in play across the board's four tabs:
// "attention" (amber — Overdue, Outstanding: both financial/schedule
// warnings), "success" (green — Ready: genuinely positive, ready for
// pickup), and "neutral" (Due Today: informational, not yet a concern).
// This only changes each badge's color; it never touches which tab is
// "active" or what `?tab=` value a click navigates to.
function TabLink({
  tab,
  activeTab,
  label,
  count,
  tone = "neutral",
}: {
  tab: Tab;
  activeTab: Tab;
  label: string;
  count: number;
  tone?: "neutral" | "attention" | "success";
}) {
  const isActive = tab === activeTab;
  const badgeTone =
    // A zero recedes rather than shouting a colour: "0 overdue" is good
    // news and must not wear the same amber as "7 overdue".
    count === 0
      ? "bg-paper text-graphite/40"
      : tone === "attention"
        ? "bg-amber/15 text-amber"
        : tone === "success"
          ? "bg-success/15 text-success"
          : "bg-paper text-graphite/60";
  return (
    <Link
      href={`/orders?tab=${tab}`}
      aria-current={isActive ? "page" : undefined}
      className={`flex flex-none items-center gap-2 whitespace-nowrap rounded-sm px-3.5 py-1.5 text-sm font-medium transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1 focus-visible:ring-offset-card ${
        isActive ? "bg-indigo text-white shadow-sm" : "text-graphite/70 hover:bg-paper hover:text-ink"
      }`}
    >
      {label}
      <span
        className={`tabular-nums rounded-full px-1.5 py-0.5 text-xs ${isActive ? "bg-white/20 text-white" : badgeTone}`}
      >
        {count}
      </span>
    </Link>
  );
}
