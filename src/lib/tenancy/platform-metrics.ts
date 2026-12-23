// Cross-shop figures for the Stitch Hub console.
//
// This is the one module in the codebase that deliberately reads across
// tenants, so it is also the one that must never be reachable from a
// shop screen. Every caller is under /platform, behind
// requirePlatformAdmin().
//
// Written as grouped aggregates rather than a per-shop loop: a console
// listing fifty shops must not issue two hundred queries. Five queries
// serve any number of shops.

import { prisma } from "@/lib/prisma";

export interface ShopSummary {
  id: string;
  slug: string;
  name: string;
  codePrefix: string;
  isActive: boolean;
  createdAt: Date;
  customerCount: number;
  orderCount: number;
  openOrderCount: number;
  /** Sum of balanceAmount across this shop's undelivered orders, as a plain number for display only — never used in a calculation that writes money back. */
  outstanding: number;
  /** When this shop last created an order. Null means it has never taken one — the single most useful "is this shop actually live?" signal. */
  lastOrderAt: Date | null;
}

export interface PlatformTotals {
  shops: number;
  activeShops: number;
  customers: number;
  orders: number;
  outstanding: number;
}

/**
 * Every shop with its headline figures, newest first.
 *
 * Counts exclude soft-deleted customers, matching what each shop sees
 * on its own screens — a console that disagreed with the shop's own
 * customer count would be worse than no console.
 */
export async function listShopSummaries(): Promise<ShopSummary[]> {
  const [shops, customerCounts, orderCounts, openOrderAgg, lastOrders] = await Promise.all([
    prisma.shop.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.customer.groupBy({ by: ["shopId"], where: { deletedAt: null }, _count: { _all: true } }),
    prisma.order.groupBy({ by: ["shopId"], _count: { _all: true } }),
    prisma.order.groupBy({
      by: ["shopId"],
      where: { status: { not: "DELIVERED" } },
      _count: { _all: true },
      _sum: { balanceAmount: true },
    }),
    prisma.order.groupBy({ by: ["shopId"], _max: { createdAt: true } }),
  ]);

  const byShop = <T extends { shopId: string }>(rows: T[]) => new Map(rows.map((r) => [r.shopId, r]));
  const customers = byShop(customerCounts);
  const orders = byShop(orderCounts);
  const open = byShop(openOrderAgg);
  const last = byShop(lastOrders);

  return shops.map((shop) => ({
    id: shop.id,
    slug: shop.slug,
    name: shop.name,
    codePrefix: shop.codePrefix,
    isActive: shop.isActive,
    createdAt: shop.createdAt,
    customerCount: customers.get(shop.id)?._count._all ?? 0,
    orderCount: orders.get(shop.id)?._count._all ?? 0,
    openOrderCount: open.get(shop.id)?._count._all ?? 0,
    outstanding: Number(open.get(shop.id)?._sum.balanceAmount ?? 0),
    lastOrderAt: last.get(shop.id)?._max.createdAt ?? null,
  }));
}

/** Platform-wide roll-up, derived from the same summaries so the two can never disagree. */
export function totalsFrom(summaries: ShopSummary[]): PlatformTotals {
  return {
    shops: summaries.length,
    activeShops: summaries.filter((s) => s.isActive).length,
    customers: summaries.reduce((sum, s) => sum + s.customerCount, 0),
    orders: summaries.reduce((sum, s) => sum + s.orderCount, 0),
    outstanding: summaries.reduce((sum, s) => sum + s.outstanding, 0),
  };
}
