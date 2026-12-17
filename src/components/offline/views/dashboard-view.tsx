"use client";

// Phase 3 (offline shell), Group 4 — offline equivalent of
// src/app/(app)/overview/page.tsx (the real Dashboard). Reads through
// Phase 2's read-adapters.ts (readOrderStatsLocally/readRecentOrdersLocally/
// readRecentCustomersLocally/readShopSettingsLocally) instead of Prisma —
// same four stat numbers, same two recent-activity lists, same
// SectionCard/StatusBadge presentational components the online page
// already uses (both are plain, data-less wrappers — safe to reuse
// inside this Client Component). Every inline navigation uses ShellLink
// (pushState), never next/link — see offline-nav-context.tsx's comment.
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/ui/page-container";
import { SectionCard } from "@/components/ui/section-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { ShellLink } from "@/components/offline/shell-link";
import { formatDate, formatMoney, formatOrderNumber, formatRelativeTime } from "@/lib/format";
import {
  readOrderStatsLocally,
  readRecentOrdersLocally,
  readRecentCustomersLocally,
  readShopSettingsLocally,
  type LocalOrderStats,
  type LocalRecentOrderRow,
  type LocalRecentCustomerRow,
} from "@/lib/offline/read-adapters";
import { en } from "@/lib/locale";

export function DashboardView() {
  const [stats, setStats] = useState<LocalOrderStats | null>(null);
  const [recentOrders, setRecentOrders] = useState<LocalRecentOrderRow[]>([]);
  const [recentCustomers, setRecentCustomers] = useState<LocalRecentCustomerRow[]>([]);
  const [shopName, setShopName] = useState<string>(en.app.name);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const [statsResult, orders, customers, settings] = await Promise.all([
        readOrderStatsLocally(),
        readRecentOrdersLocally(8),
        readRecentCustomersLocally(6),
        readShopSettingsLocally(),
      ]);
      if (cancelled) return;
      setStats(statsResult);
      setRecentOrders(orders);
      setRecentCustomers(customers);
      setShopName(settings?.name?.trim() || en.app.name);
      setLoaded(true);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-paper">
      <PageContainer size="xl">
        <h1 className="text-2xl font-semibold tracking-tight text-graphite">
          {en.dashboard.welcomeTemplate.replace("{shop}", shopName)}
        </h1>
        <p className="mt-1 text-xs text-graphite/50">Showing what was last saved on this device — offline.</p>

        {loaded && stats && (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile label={en.search.dueToday} value={stats.dueTodayCount} />
            <StatTile label={en.search.overdue} value={stats.overdueCount} attention={stats.overdueCount > 0} />
            <StatTile
              label={en.search.outstanding}
              value={formatMoney(stats.outstandingTotal)}
              attention={Number(stats.outstandingTotal) > 0}
            />
            <StatTile label={en.orderBoard.tabReady} value={stats.readyCount} />
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-2.5">
          <ShellLink
            to="/customers/new"
            className="rounded-sm bg-indigo px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-hover hover:no-underline"
          >
            {en.search.newCustomerOnly}
          </ShellLink>
          <ShellLink
            to="/orders"
            className="rounded-sm border border-rule bg-card px-4 py-2.5 text-sm text-graphite transition hover:border-indigo/40 hover:bg-paper hover:no-underline"
          >
            {en.dashboard.viewOrderBoard}
          </ShellLink>
          <ShellLink
            to="/customers"
            className="rounded-sm border border-rule bg-card px-4 py-2.5 text-sm text-graphite transition hover:border-indigo/40 hover:bg-paper hover:no-underline"
          >
            {en.dashboard.quickActionSearch}
          </ShellLink>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_340px]">
          <SectionCard title={en.dashboard.recentOrders}>
            {loaded && recentOrders.length === 0 ? (
              <p className="text-sm text-graphite/50">{en.dashboard.recentOrdersEmpty}</p>
            ) : (
              <ul className="divide-y divide-rule/60">
                {recentOrders.map((order) => (
                  <li key={order.id}>
                    <ShellLink
                      to={`/customers/${order.customerId}/orders/${order.id}`}
                      className="flex w-full items-center gap-3 py-2.5 text-left text-sm transition hover:bg-paper hover:no-underline"
                    >
                      <span className="w-12 flex-none tabular-nums font-semibold text-ink">
                        {order.orderNumber ? formatOrderNumber(order.orderNumber) : "—"}
                      </span>
                      <span className="min-w-[7rem] flex-1 truncate text-graphite">{order.customerName}</span>
                      <span className="hidden flex-none tabular-nums text-graphite/60 sm:inline">
                        {order.deliveryDate ? formatDate(new Date(order.deliveryDate)) : "—"}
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
                    </ShellLink>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={en.dashboard.recentCustomers}>
            {loaded && recentCustomers.length === 0 ? (
              <p className="text-sm text-graphite/50">{en.dashboard.recentCustomersEmpty}</p>
            ) : (
              <ul className="divide-y divide-rule/60">
                {recentCustomers.map((customer) => (
                  <li key={customer.id}>
                    <ShellLink
                      to={`/customers/${customer.id}`}
                      className="block w-full py-2.5 text-left text-sm transition hover:bg-paper hover:no-underline"
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="min-w-0 truncate font-medium text-graphite">{customer.name}</span>
                        <span className="flex-none text-xs text-graphite/50">{formatRelativeTime(customer.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 block tabular-nums text-xs text-graphite/60">{customer.phonePrimary}</span>
                    </ShellLink>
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

function StatTile({ label, value, attention = false }: { label: string; value: string | number; attention?: boolean }) {
  return (
    <div className="rounded-sm border border-rule bg-card p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-graphite/55">{label}</p>
      <p className={`mt-1 whitespace-nowrap text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl ${attention ? "text-amber" : "text-graphite"}`}>
        {value}
      </p>
    </div>
  );
}
