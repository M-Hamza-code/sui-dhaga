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

        <div className="mt-4 flex flex-wrap gap-1.5 rounded-sm border border-rule bg-card p-1.5 shadow-sm">
          {TABS.map(({ tab: t, label }) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`flex items-center gap-2 rounded-sm px-3.5 py-1.5 text-sm font-medium transition ${
                tab === t ? "bg-indigo text-white" : "text-graphite/70 hover:bg-paper hover:text-ink"
              }`}
            >
              {label}
              <span className={`tabular-nums rounded-full px-1.5 py-0.5 text-xs ${tab === t ? "bg-white/20 text-white" : "bg-paper text-graphite/60"}`}>
                {countFor(t)}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4">
          {loaded && rows.length === 0 ? (
            <EmptyState title={en.orderBoard.emptyHint} description={en.orderBoard.emptyHint} />
          ) : (
            <div className="overflow-x-auto rounded-sm border border-rule bg-card shadow-sm">
              <table className="w-full text-sm">
                <tbody>
                  {rows.map((order) => {
                    const orderNumberDisplay = order.orderNumber ? formatOrderNumber(order.orderNumber) : "Pending sync…";
                    return (
                      <tr key={order.id} className="border-b border-rule/60 transition last:border-b-0 hover:bg-indigo/5">
                        <td className="p-0">
                          <ShellLink
                            to={`/customers/${order.customerId}/orders/${order.id}`}
                            className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:no-underline"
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
                        <td className="p-0 pr-2">
                          <OrderStatusForm customerId={order.customerId} orderId={order.id} status={order.status} />
                        </td>
                        <td className="p-0 pr-2">
                          <OfflineDeleteOrderIconButton
                            customerId={order.customerId}
                            orderId={order.id}
                            orderNumberDisplay={orderNumberDisplay}
                            onDeleted={reload}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </PageContainer>
    </main>
  );
}
