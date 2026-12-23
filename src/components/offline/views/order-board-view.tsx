"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/orders/page.tsx, reusing Phase 2's
// readOrderBoardCountsLocally()/readOrdersByTabLocally() instead of the
// 7 separate Prisma counts/queries that page runs. Tab state lives in
// this component's own React state (not a `?tab=` URL param — this
// view is reached through many different pathnames already, and a
// second query-string layer on top of the shell's own pushState router
// would be unnecessary complexity for a single offline session).
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/status-badge";
import { CELL_LINK, CELL_LINK_TD, DataTable, SkeletonRows, Tr } from "@/components/ui/data-table";
import { ShellLink } from "@/components/offline/shell-link";
import { OrderStatusForm } from "@/components/orders/order-status-form";
import { OfflineDeleteOrderIconButton } from "@/components/offline/offline-delete-order-icon-button";
import { formatDate, formatMoney, formatOrderNumber } from "@/lib/format";
import {
  readOrderBoardCountsLocally,
  readOrdersByTabLocally,
  type LocalOrderBoardCounts,
  type LocalOrderBoardRow,
  type OrderBoardTab,
} from "@/lib/offline/read-adapters";
import { en } from "@/lib/locale";

const TABS: { tab: OrderBoardTab; label: string }[] = [
  { tab: "all", label: en.orderBoard.tabAll },
  { tab: "new", label: en.orderBoard.tabNew },
  { tab: "overdue", label: en.search.overdue },
  { tab: "due-today", label: en.search.dueToday },
  { tab: "stitching", label: en.orderBoard.tabStitching },
  { tab: "ready", label: en.orderBoard.tabReady },
  { tab: "outstanding", label: en.orderBoard.tabOutstanding },
  { tab: "delivered", label: en.orderBoard.tabDelivered },
];

export function OrderBoardView() {
  const [counts, setCounts] = useState<LocalOrderBoardCounts | null>(null);
  const [tab, setTab] = useState<OrderBoardTab>("all");
  const [rows, setRows] = useState<LocalOrderBoardRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  function reload() {
    readOrderBoardCountsLocally().then(setCounts);
    readOrdersByTabLocally(tab).then(setRows);
  }

  useEffect(() => {
    readOrderBoardCountsLocally().then(setCounts);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    readOrdersByTabLocally(tab).then((result) => {
      if (cancelled) return;
      setRows(result);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  function countFor(t: OrderBoardTab): number {
    if (!counts) return 0;
    switch (t) {
      case "all":
        return counts.all;
      case "new":
        return counts.new;
      case "overdue":
        return counts.overdue;
      case "due-today":
        return counts.dueToday;
      case "stitching":
        return counts.stitching;
      case "ready":
        return counts.ready;
      case "outstanding":
        return counts.outstanding;
      case "delivered":
        return counts.delivered;
    }
  }

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="xl">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">{en.nav.orderBoard}</h1>

        {/* Same scrolling single row as the online board — see the note
            in src/app/(app)/orders/page.tsx for why eight tabs must not
            wrap. The two screens are the same screen to the person using
            them, so they must not reflow differently. */}
        <div className="-mx-4 mt-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex min-w-full gap-1 rounded-md border border-rule bg-card p-1 shadow-sm">
            {TABS.map(({ tab: t, label }) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-current={tab === t ? "page" : undefined}
                className={`flex flex-none items-center gap-2 whitespace-nowrap rounded-sm px-3.5 py-1.5 text-sm font-medium transition-colors duration-fast ease-out focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo focus-visible:ring-offset-1 focus-visible:ring-offset-card ${
                  tab === t ? "bg-indigo text-white shadow-sm" : "text-graphite/70 hover:bg-paper hover:text-ink"
                }`}
              >
                {label}
                <span className={`tabular-nums rounded-full px-1.5 py-0.5 text-xs ${tab === t ? "bg-white/20 text-white" : "bg-paper text-graphite/60"}`}>
                  {countFor(t)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          {loaded && rows.length === 0 ? (
            <EmptyState title={en.orderBoard.emptyHint} description={en.orderBoard.emptyHint} />
          ) : (
            <DataTable>
                <tbody>
                  {!loaded && <SkeletonRows columns={3} />}
                  {rows.map((order) => {
                    const orderNumberDisplay = order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…";
                    return (
                      <Tr key={order.id}>
                        <td className={CELL_LINK_TD}>
                          <ShellLink
                            to={`/customers/${order.customerId}/orders/${order.id}`}
                            className={`${CELL_LINK.app} flex w-full flex-wrap items-center gap-3 text-left hover:no-underline`}
                          >
                            <span className="tabular-nums font-semibold text-ink">{orderNumberDisplay}</span>
                            <span className="min-w-[8rem] flex-1 truncate text-graphite">{order.customerName}</span>
                            <span className="tabular-nums text-graphite/60">{order.customerPhonePrimary}</span>
                            <span className="tabular-nums text-graphite/70">
                              {order.deliveryDate ? formatDate(new Date(order.deliveryDate)) : "—"}
                            </span>
                            <span className={`tabular-nums ${Number(order.balanceAmount) > 0 ? "text-amber" : "text-graphite/40"}`}>
                              {formatMoney(order.balanceAmount)}
                            </span>
                            <StatusBadge status={order.status} />
                          </ShellLink>
                        </td>
                        <td className="px-2 py-2.5">
                          <OrderStatusForm customerId={order.customerId} orderId={order.id} status={order.status} />
                        </td>
                        <td className="py-2.5 pr-4 text-right">
                          <OfflineDeleteOrderIconButton
                            customerId={order.customerId}
                            orderId={order.id}
                            orderNumberDisplay={orderNumberDisplay}
                            onDeleted={reload}
                          />
                        </td>
                      </Tr>
                    );
                  })}
                </tbody>
            </DataTable>
          )}
        </div>
      </PageContainer>
    </main>
  );
}
