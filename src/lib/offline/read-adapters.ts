// Phase 2 (offline shell) — pure, read-only Dexie adapters for the data
// the offline-first app shell needs once it starts rendering from local
// storage instead of a server-rendered page. This file WRITES NOTHING:
// every export here only reads from the existing Phase 2 Dexie tables
// (already fully populated by runInitialSync() — see initial-sync.ts),
// and none of it touches the sync queue, authentication, Prisma, or any
// existing online API route.
//
// Each function mirrors one specific Prisma query already used by an
// existing Server Component page, as closely as the Dexie-mirrored data
// allows — same filter rules, same ordering, same selected fields (named
// in each function's own comment) — so the offline-rendered version of a
// screen shows the same thing its online counterpart would, not a
// second, drifting definition of "due today" or "overdue". Following the
// EXISTING house convention already established by overview/page.tsx and
// orders/page.tsx themselves (same where-clauses "copied, not imported"
// between those two files' own comments): this file does not refactor
// those pages to share code with it, it only mirrors their already-
// duplicated logic a third time, now against Dexie instead of Postgres.
//
// Reuses what already exists rather than re-implementing it:
//   - searchCustomersLocally() (customer-search-local.ts) for the
//     SEARCH case — not duplicated here.
//   - parseDefaultPrices()/parseDefaultGarmentPrices() (shop-settings.ts)
//     for the one place ShopSettings.defaultPrices' opaque JSON shape is
//     trusted from — the exact same rule types.ts's own comment on
//     LocalShopSettings.defaultPrices asks for.
//   - getTodayRange() (date-range.ts) — the exact same "today" boundary
//     dashboard/page.tsx, overview/page.tsx and orders/page.tsx already
//     share, evaluated here on the BROWSER's own local clock instead of
//     the server's. Any difference between the two is inherited exactly
//     as the already-shipped online pages already behave — not a new
//     divergence introduced by this file.
//
// Every function fails safe: `null`/`[]` when IndexedDB isn't available
// (matches isOfflineDbAvailable()'s own existing callers throughout this
// codebase — see sync-status.ts), never throws, never fabricates a
// result it cannot actually read.
//
// Nothing in this file is wired into any page or component yet — that is
// explicitly the next phase's job, not this one's.
import { getOfflineDb, isOfflineDbAvailable } from "./db";
import { getTodayRange } from "@/lib/date-range";
import {
  parseDefaultPrices,
  parseDefaultGarmentPrices,
  type DefaultPricesMap,
  type DefaultGarmentPricesMap,
} from "@/lib/shop-settings";
import type { CustomerSearchResult } from "@/lib/customer-search";
import type {
  LocalCustomer,
  LocalMeasurement,
  LocalCoatMeasurement,
  LocalOrder,
  LocalOrderItem,
  LocalMeasurementSnapshot,
  LocalDesignOption,
  LocalShopSettings,
  DesignOptionCategory,
  OrderStatus,
} from "./types";

// ── Cent-precise summation (display aggregate only) ─────────────────────
// Same algorithm as money.ts's own (unexported) toCents/fromCents — never
// floating-point math on a money value, matching this app's existing
// rule. Not imported from money.ts because that file doesn't export
// these two helpers; duplicated here as the smallest safe way to reuse
// the ALGORITHM without changing money.ts's own public surface for a
// single display-only summation no other file currently needs.
function toCentsSafe(amount: string): number {
  const [wholePart, fractionPart = ""] = amount.split(".");
  const cents = fractionPart.padEnd(2, "0").slice(0, 2);
  return Number(wholePart) * 100 + Number(cents);
}
function fromCentsSafe(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const frac = String(Math.abs(cents) % 100).padStart(2, "0");
  return `${whole}.${frac}`;
}

// ── 1. Dashboard stats + recent orders/customers (overview/page.tsx) ───

export interface LocalOrderStats {
  dueTodayCount: number;
  overdueCount: number;
  readyCount: number;
  /** Sum of balanceAmount across every not-yet-delivered order with balanceAmount > 0 — mirrors overview/page.tsx's outstandingResult aggregate. */
  outstandingTotal: string;
}

/** Mirrors overview/page.tsx's dueTodayCount/overdueCount/readyCount/outstandingResult — the same four stat-card numbers, also reused by dashboard/page.tsx's bottom strip (minus readyCount there). */
export async function readOrderStatsLocally(): Promise<LocalOrderStats | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const { start, end } = getTodayRange();
  const startIso = start.toISOString();
  const endIso = end.toISOString();

  const orders = await db.orders.toArray();
  let dueTodayCount = 0;
  let overdueCount = 0;
  let readyCount = 0;
  let outstandingCents = 0;
  for (const o of orders) {
    const notDelivered = o.status !== "DELIVERED";
    if (notDelivered && o.deliveryDate !== null && o.deliveryDate >= startIso && o.deliveryDate < endIso) dueTodayCount++;
    if (notDelivered && o.deliveryDate !== null && o.deliveryDate < startIso) overdueCount++;
    if (o.status === "READY") readyCount++;
    if (notDelivered && Number(o.balanceAmount) > 0) outstandingCents += toCentsSafe(o.balanceAmount);
  }
  return { dueTodayCount, overdueCount, readyCount, outstandingTotal: fromCentsSafe(outstandingCents) };
}

export interface LocalRecentOrderRow {
  id: string;
  orderNumber: string | null;
  customerId: string;
  customerName: string;
  status: OrderStatus;
  deliveryDate: string | null;
  balanceAmount: string;
}

/** Mirrors overview/page.tsx's recentOrders query: orderBy createdAt desc, take `limit` (default 8), with the customer's name. */
export async function readRecentOrdersLocally(limit = 8): Promise<LocalRecentOrderRow[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  const orders = await db.orders.toArray();
  orders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const top = orders.slice(0, limit);
  const customerIds = Array.from(new Set(top.map((o) => o.customerId)));
  const customers = customerIds.length > 0 ? await db.customers.bulkGet(customerIds) : [];
  const customerById = new Map(customers.filter((c): c is LocalCustomer => !!c).map((c) => [c.id, c]));
  return top.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    customerId: o.customerId,
    customerName: customerById.get(o.customerId)?.name ?? "",
    status: o.status,
    deliveryDate: o.deliveryDate,
    balanceAmount: o.balanceAmount,
  }));
}

export interface LocalRecentCustomerRow {
  id: string;
  name: string;
  phonePrimary: string;
  createdAt: string;
}

/** Mirrors overview/page.tsx's recentCustomers query: deletedAt null, orderBy createdAt desc, take `limit` (default 6). */
export async function readRecentCustomersLocally(limit = 6): Promise<LocalRecentCustomerRow[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  // Filtered in memory, not via a `deletedAt` Dexie query — same reason
  // customer-search-local.ts already does this: IndexedDB can't index a
  // null key, so `deletedAt === null` is never queried as an index.
  const active = (await db.customers.toArray()).filter((c) => !c.deletedAt);
  active.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return active.slice(0, limit).map((c) => ({ id: c.id, name: c.name, phonePrimary: c.phonePrimary, createdAt: c.createdAt }));
}

/** Read-only single-row cache — mirrors prisma.shopSettings.findUnique({ where: { singleton: true } }). Used for the Dashboard greeting/"needs setup" check and as the source for the default-prices readers below. */
export async function readShopSettingsLocally(): Promise<LocalShopSettings | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const rows = await db.shopSettings.toArray();
  return rows[0] ?? null;
}

// ── 2. Customer list + customer details ─────────────────────────────────

/** Mirrors dashboard/page.tsx's idle-state `allCustomers`: deletedAt null, orderBy name asc, shaped into the same CustomerSearchResult every search result already uses. For a typed query, reuse searchCustomersLocally() (customer-search-local.ts) instead — this is only the idle/no-query list. */
export async function readAllCustomersLocally(): Promise<CustomerSearchResult[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  const active = (await db.customers.toArray()).filter((c) => !c.deletedAt);
  active.sort((a, b) => a.name.localeCompare(b.name));
  if (active.length === 0) return [];

  const ids = active.map((c) => c.id);
  const [orders, measurements] = await Promise.all([
    db.orders.where("customerId").anyOf(ids).toArray(),
    db.measurements.where("customerId").anyOf(ids).toArray(),
  ]);

  const orderCountById = new Map<string, number>();
  const lastOrderAtById = new Map<string, string>();
  for (const order of orders) {
    orderCountById.set(order.customerId, (orderCountById.get(order.customerId) ?? 0) + 1);
    const prev = lastOrderAtById.get(order.customerId);
    if (!prev || order.orderDate > prev) lastOrderAtById.set(order.customerId, order.orderDate);
  }
  const measurementUpdatedAtById = new Map(measurements.map((m) => [m.customerId, m.updatedAt]));

  return active.map((c): CustomerSearchResult => {
    const lastOrderAtIso = lastOrderAtById.get(c.id);
    const measurementUpdatedAtIso = measurementUpdatedAtById.get(c.id);
    return {
      id: c.id,
      name: c.name,
      customerCode: c.customerCode,
      phonePrimary: c.phonePrimary,
      orderCount: orderCountById.get(c.id) ?? 0,
      lastOrderAt: lastOrderAtIso ? new Date(lastOrderAtIso) : null,
      measurementUpdatedAt: measurementUpdatedAtIso ? new Date(measurementUpdatedAtIso) : null,
    };
  });
}

export interface LocalCustomerListRow {
  id: string;
  customerCode: string | null;
  name: string;
  phonePrimary: string;
  createdAt: string;
}

/** Mirrors customers/page.tsx's legacy list: deletedAt null, orderBy createdAt desc, id/customerCode/name/phonePrimary/createdAt only — no orders/measurements join, that page doesn't show them. Distinct from readAllCustomersLocally() above, which mirrors dashboard/page.tsx's idle list instead (name asc, no createdAt) — the two online pages sort/show different things. */
export async function readAllCustomersLegacyLocally(): Promise<LocalCustomerListRow[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  const active = (await db.customers.toArray()).filter((c) => !c.deletedAt);
  active.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return active.map((c) => ({
    id: c.id,
    customerCode: c.customerCode,
    name: c.name,
    phonePrimary: c.phonePrimary,
    createdAt: c.createdAt,
  }));
}

export interface LocalCustomerDetail {
  customer: LocalCustomer;
  measurement: LocalMeasurement | null;
  coatMeasurement: LocalCoatMeasurement | null;
  orders: (LocalOrder & { itemCount: number })[];
}

/** Mirrors customers/[customerId]/page.tsx's query: customer (no deletedAt filter — a soft-deleted customer's reserved record still resolves here, same as the server page), its measurement/coatMeasurement, and every order with its item count, newest first. */
export async function readCustomerDetailLocally(customerId: string): Promise<LocalCustomerDetail | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const customer = await db.customers.get(customerId);
  if (!customer) return null;

  const [measurement, coatMeasurement, orders] = await Promise.all([
    db.measurements.where("customerId").equals(customerId).first(),
    db.coatMeasurements.where("customerId").equals(customerId).first(),
    db.orders.where("customerId").equals(customerId).toArray(),
  ]);
  orders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const itemCounts = await Promise.all(orders.map((o) => db.orderItems.where("orderId").equals(o.id).count()));

  return {
    customer,
    measurement: measurement ?? null,
    coatMeasurement: coatMeasurement ?? null,
    orders: orders.map((o, i) => ({ ...o, itemCount: itemCounts[i] })),
  };
}

// ── 3. Order list + order details ────────────────────────────────────────

export type OrderBoardTab = "all" | "new" | "overdue" | "due-today" | "stitching" | "ready" | "outstanding" | "delivered";

export interface LocalOrderBoardCounts {
  all: number;
  new: number;
  overdue: number;
  dueToday: number;
  stitching: number;
  ready: number;
  outstanding: number;
  delivered: number;
}

/** Mirrors orders/page.tsx's 7 tab counts (allCount/newCount/overdueCount/dueTodayCount/readyCount/outstandingCount/deliveredCount) — same where-clauses, one pass over the local orders table instead of 7 separate Prisma counts. */
export async function readOrderBoardCountsLocally(): Promise<LocalOrderBoardCounts | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const { start, end } = getTodayRange();
  const startIso = start.toISOString();
  const endIso = end.toISOString();

  const orders = await db.orders.toArray();
  const counts: LocalOrderBoardCounts = { all: 0, new: 0, overdue: 0, dueToday: 0, stitching: 0, ready: 0, outstanding: 0, delivered: 0 };
  for (const o of orders) {
    counts.all++;
    if (o.status === "NEW") counts.new++;
    if (o.status === "STITCHING") counts.stitching++;
    if (o.status === "READY") counts.ready++;
    if (o.status === "DELIVERED") counts.delivered++;
    const notDelivered = o.status !== "DELIVERED";
    if (notDelivered && o.deliveryDate !== null && o.deliveryDate < startIso) counts.overdue++;
    if (notDelivered && o.deliveryDate !== null && o.deliveryDate >= startIso && o.deliveryDate < endIso) counts.dueToday++;
    if (notDelivered && Number(o.balanceAmount) > 0) counts.outstanding++;
  }
  return counts;
}

export interface LocalOrderBoardRow {
  id: string;
  orderNumber: string | null;
  customerId: string;
  customerName: string;
  customerPhonePrimary: string;
  deliveryDate: string | null;
  balanceAmount: string;
  status: OrderStatus;
  itemCount: number;
}

/** Mirrors orders/page.tsx's per-tab `orders` query: same 7 `where` branches, orderBy deliveryDate asc (nulls last, matching Postgres's own ASC default), with customer name/phone and item count. */
export async function readOrdersByTabLocally(tab: OrderBoardTab): Promise<LocalOrderBoardRow[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  const { start, end } = getTodayRange();
  const startIso = start.toISOString();
  const endIso = end.toISOString();

  const allOrders = await db.orders.toArray();
  const filtered = allOrders.filter((o) => {
    switch (tab) {
      case "all":
        return true;
      case "new":
        return o.status === "NEW";
      case "overdue":
        return o.status !== "DELIVERED" && o.deliveryDate !== null && o.deliveryDate < startIso;
      case "due-today":
        return o.status !== "DELIVERED" && o.deliveryDate !== null && o.deliveryDate >= startIso && o.deliveryDate < endIso;
      case "stitching":
        return o.status === "STITCHING";
      case "ready":
        return o.status === "READY";
      case "outstanding":
        return o.status !== "DELIVERED" && Number(o.balanceAmount) > 0;
      case "delivered":
        return o.status === "DELIVERED";
    }
  });
  filtered.sort((a, b) => {
    if (a.deliveryDate === null && b.deliveryDate === null) return 0;
    if (a.deliveryDate === null) return 1;
    if (b.deliveryDate === null) return -1;
    return a.deliveryDate < b.deliveryDate ? -1 : a.deliveryDate > b.deliveryDate ? 1 : 0;
  });

  const customerIds = Array.from(new Set(filtered.map((o) => o.customerId)));
  const customers = customerIds.length > 0 ? await db.customers.bulkGet(customerIds) : [];
  const customerById = new Map(customers.filter((c): c is LocalCustomer => !!c).map((c) => [c.id, c]));
  const itemCounts = await Promise.all(filtered.map((o) => db.orderItems.where("orderId").equals(o.id).count()));

  return filtered.map((o, i) => {
    const customer = customerById.get(o.customerId);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      customerId: o.customerId,
      customerName: customer?.name ?? "",
      customerPhonePrimary: customer?.phonePrimary ?? "",
      deliveryDate: o.deliveryDate,
      balanceAmount: o.balanceAmount,
      status: o.status,
      itemCount: itemCounts[i],
    };
  });
}

export interface LocalOrderDetail {
  order: LocalOrder;
  customer: LocalCustomer | null;
  pocketOption: LocalDesignOption | null;
  pocketOption2: LocalDesignOption | null;
  pattiOption: LocalDesignOption | null;
  panchaOption: LocalDesignOption | null;
  defaultMeasurementSnapshot: LocalMeasurementSnapshot | null;
  items: (LocalOrderItem & {
    measurementSnapshot: LocalMeasurementSnapshot | null;
    pocketOption: LocalDesignOption | null;
    pocketOption2: LocalDesignOption | null;
  })[];
}

/**
 * Mirrors customers/[customerId]/orders/[orderId]/page.tsx's query: the
 * order, its customer, pocket/patti/pancha design options, its default
 * measurement snapshot, and every item with its own override snapshot/
 * pocket option where one exists. Ownership (does this order actually
 * belong to the customerId in the URL) is the CALLER's job, same as the
 * server page itself only checks it after the fetch — this adapter does
 * not take or enforce a customerId.
 */
export async function readOrderDetailLocally(orderId: string): Promise<LocalOrderDetail | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const order = await db.orders.get(orderId);
  if (!order) return null;

  const [customer, items] = await Promise.all([
    db.customers.get(order.customerId),
    db.orderItems.where("orderId").equals(orderId).sortBy("position"),
  ]);

  const designOptionIds = Array.from(
    new Set(
      [
        order.pocketOptionId,
        order.pocketOptionId2,
        order.pattiOptionId,
        order.panchaOptionId,
        ...items.map((i) => i.pocketOptionId),
        ...items.map((i) => i.pocketOptionId2),
      ].filter((id): id is string => id !== null)
    )
  );
  const snapshotIds = Array.from(
    new Set(
      [order.defaultMeasurementSnapshotId, ...items.map((i) => i.measurementSnapshotId)].filter((id): id is string => id !== null)
    )
  );

  // bulkGet() with an empty id array resolves to [] without querying —
  // no need to special-case it the way anyOf() elsewhere in this file
  // must be (anyOf([]) is the one Dexie call that doesn't like an empty
  // array; bulkGet is not that call).
  const [designOptions, snapshots] = await Promise.all([
    db.designOptions.bulkGet(designOptionIds),
    db.measurementSnapshots.bulkGet(snapshotIds),
  ]);
  const designOptionById = new Map(designOptions.filter((d): d is LocalDesignOption => !!d).map((d) => [d.id, d]));
  const snapshotById = new Map(snapshots.filter((s): s is LocalMeasurementSnapshot => !!s).map((s) => [s.id, s]));

  return {
    order,
    customer: customer ?? null,
    pocketOption: order.pocketOptionId ? designOptionById.get(order.pocketOptionId) ?? null : null,
    pocketOption2: order.pocketOptionId2 ? designOptionById.get(order.pocketOptionId2) ?? null : null,
    pattiOption: order.pattiOptionId ? designOptionById.get(order.pattiOptionId) ?? null : null,
    panchaOption: order.panchaOptionId ? designOptionById.get(order.panchaOptionId) ?? null : null,
    defaultMeasurementSnapshot: order.defaultMeasurementSnapshotId
      ? snapshotById.get(order.defaultMeasurementSnapshotId) ?? null
      : null,
    items: items.map((item) => ({
      ...item,
      measurementSnapshot: item.measurementSnapshotId ? snapshotById.get(item.measurementSnapshotId) ?? null : null,
      pocketOption: item.pocketOptionId ? designOptionById.get(item.pocketOptionId) ?? null : null,
      pocketOption2: item.pocketOptionId2 ? designOptionById.get(item.pocketOptionId2) ?? null : null,
    })),
  };
}

// ── 4. Measurements ──────────────────────────────────────────────────────

/** Mirrors the `measurement` relation read on customer/[customerId]/page.tsx and measurement/edit/page.tsx (by customerId — the real 1:1 key). */
export async function readMeasurementLocally(customerId: string): Promise<LocalMeasurement | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const row = await db.measurements.where("customerId").equals(customerId).first();
  return row ?? null;
}

/** Coat-mode sibling of readMeasurementLocally — mirrors the `coatMeasurement` relation read on the same pages plus coat-measurement/edit/page.tsx. */
export async function readCoatMeasurementLocally(customerId: string): Promise<LocalCoatMeasurement | null> {
  if (!isOfflineDbAvailable()) return null;
  const db = getOfflineDb();
  await db.open();
  const row = await db.coatMeasurements.where("customerId").equals(customerId).first();
  return row ?? null;
}

// ── 5. Default prices + design options ───────────────────────────────────

/** Mirrors `prisma.designOption.findMany({ where: { category, isActive: true }, orderBy: { sortOrder: "asc" } })` — used by the New/Edit Order pages for Pocket/Patti/Pancha choices. isActive is filtered in memory (see db.ts's own comment: a boolean can't be part of a Dexie/IndexedDB index). */
export async function readDesignOptionsLocally(category: DesignOptionCategory): Promise<LocalDesignOption[]> {
  if (!isOfflineDbAvailable()) return [];
  const db = getOfflineDb();
  await db.open();
  const rows = await db.designOptions.where("category").equals(category).toArray();
  return rows.filter((o) => o.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Reuses parseDefaultPrices() (shop-settings.ts) — the one place ShopSettings.defaultPrices' opaque JSON is trusted from, same rule applied to the Dexie-cached copy as to the live Postgres value. */
export async function readDefaultPricesLocally(): Promise<DefaultPricesMap> {
  const settings = await readShopSettingsLocally();
  return parseDefaultPrices(settings?.defaultPrices);
}

/** Reuses parseDefaultGarmentPrices() (shop-settings.ts) — same rule as readDefaultPricesLocally, for the Prince Coat/Waistcoat fixed-key pair. */
export async function readDefaultGarmentPricesLocally(): Promise<DefaultGarmentPricesMap> {
  const settings = await readShopSettingsLocally();
  return parseDefaultGarmentPrices(settings?.defaultPrices);
}
