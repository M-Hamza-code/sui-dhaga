// Phase 2 (offline shell) — regression test for src/lib/offline/read-adapters.ts.
//
// Seeds the local Dexie tables directly (no sync engine involved — these
// adapters are pure reads) and asserts each exported function's output
// against hand-computed expectations, mirroring the exact Prisma
// where-clauses/ordering the matching Server Component pages already use
// (see read-adapters.ts's own per-function comments for which page each
// one mirrors).
//
// Uses fake-indexeddb (already a devDependency — see
// test-upgrade-offline-storage-error-handling.mjs) so Dexie has a real
// IndexedDB implementation to run against under Node.
//
// Run via: npx tsx test-upgrade-offline-read-adapters.mjs
import "fake-indexeddb/auto";

if (typeof globalThis.window === "undefined") {
  globalThis.window = globalThis;
}

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}

const dbModule = await loadDefault("./src/lib/offline/db.ts");
const adapters = await loadDefault("./src/lib/offline/read-adapters.ts");
const { getOfflineDb } = dbModule;
const {
  readOrderStatsLocally,
  readRecentOrdersLocally,
  readRecentCustomersLocally,
  readShopSettingsLocally,
  readAllCustomersLocally,
  readCustomerDetailLocally,
  readOrderBoardCountsLocally,
  readOrdersByTabLocally,
  readOrderDetailLocally,
  readMeasurementLocally,
  readCoatMeasurementLocally,
  readDesignOptionsLocally,
  readDefaultPricesLocally,
  readDefaultGarmentPricesLocally,
} = adapters;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

// ── Fixture dates ──────────────────────────────────────────────────────
const now = new Date();
function daysAgoIso(days, hour = 12) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, hour, 0, 0);
  return d.toISOString();
}
const TODAY_NOON = daysAgoIso(0);
const YESTERDAY_NOON = daysAgoIso(1);

function baseCustomer(overrides) {
  return {
    id: "cust-placeholder",
    customerCode: null,
    name: "",
    phonePrimary: "",
    phoneSecondary: null,
    address: null,
    deletedAt: null,
    createdById: null,
    createdAt: daysAgoIso(5),
    updatedAt: daysAgoIso(5),
    baseUpdatedAt: daysAgoIso(5),
    syncStatus: "synced",
    ...overrides,
  };
}

function baseOrder(overrides) {
  return {
    id: "order-placeholder",
    orderNumber: null,
    customerId: "",
    orderDate: daysAgoIso(2),
    deliveryDate: null,
    measurementMode: "KAMEEZ_SHALWAR",
    suitType: null,
    collarType: null,
    bainType: null,
    cuffType: null,
    gheraType: null,
    pocketOptionId: null,
    pattiOptionId: null,
    panchaOptionId: null,
    defaultMeasurementSnapshotId: null,
    totalAmount: "1000.00",
    advanceAmount: "500.00",
    balanceAmount: "500.00",
    princeCoatUnitPrice: null,
    waistcoatUnitPrice: null,
    status: "NEW",
    createdById: null,
    note: null,
    createdAt: daysAgoIso(2),
    updatedAt: daysAgoIso(2),
    baseUpdatedAt: daysAgoIso(2),
    syncStatus: "synced",
    ...overrides,
  };
}

try {
  const db = getOfflineDb();
  await db.open();

  // ══════════════════════════════════════════════════════════════════
  // Seed customers
  // ══════════════════════════════════════════════════════════════════
  const cust1 = baseCustomer({
    id: "cust-1",
    customerCode: "SD-000001",
    name: "Ali Khan",
    phonePrimary: "03001234567",
    createdAt: daysAgoIso(3),
  });
  const cust2 = baseCustomer({
    id: "cust-2",
    customerCode: null, // not yet synced
    name: "Babar Ali",
    phonePrimary: "03007654321",
    createdAt: daysAgoIso(1),
  });
  const cust3Deleted = baseCustomer({
    id: "cust-3",
    customerCode: "SD-000003",
    name: "Zara Deleted",
    phonePrimary: "03009998888",
    deletedAt: daysAgoIso(1),
    createdAt: daysAgoIso(6),
  });
  await db.customers.bulkPut([cust1, cust2, cust3Deleted]);

  // ══════════════════════════════════════════════════════════════════
  // Seed orders — order1/order2/order4 belong to cust1, order3 to cust2
  // ══════════════════════════════════════════════════════════════════
  const order1 = baseOrder({
    id: "order-1",
    orderNumber: "000001",
    customerId: cust1.id,
    status: "NEW",
    deliveryDate: TODAY_NOON, // due today
    balanceAmount: "500.00",
    defaultMeasurementSnapshotId: "snap-1",
    createdAt: daysAgoIso(2),
  });
  const order2 = baseOrder({
    id: "order-2",
    orderNumber: "000002",
    customerId: cust1.id,
    status: "STITCHING",
    deliveryDate: YESTERDAY_NOON, // overdue
    balanceAmount: "0.00", // fully paid — excluded from outstanding
    createdAt: daysAgoIso(1),
  });
  const order3 = baseOrder({
    id: "order-3",
    orderNumber: null, // not yet synced
    customerId: cust2.id,
    status: "READY",
    deliveryDate: null,
    balanceAmount: "1000.00",
    createdAt: now.toISOString(), // most recent
  });
  const order4Delivered = baseOrder({
    id: "order-4",
    orderNumber: "000003",
    customerId: cust1.id,
    status: "DELIVERED",
    deliveryDate: daysAgoIso(10),
    balanceAmount: "200.00", // delivered — excluded from overdue/outstanding everywhere
    createdAt: daysAgoIso(4),
  });
  await db.orders.bulkPut([order1, order2, order3, order4Delivered]);

  // ══════════════════════════════════════════════════════════════════
  // Seed order items (for itemCount checks) — order1 has 2, order3 has 1
  // ══════════════════════════════════════════════════════════════════
  await db.orderItems.bulkPut([
    { id: "item-1a", orderId: order1.id, position: 1, measurementSnapshotId: null, suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null, pocketOptionId: "opt-pocket-1", measurementMode: null, coatGarmentSelection: null, createdAt: order1.createdAt, updatedAt: order1.createdAt, syncStatus: "synced" },
    { id: "item-1b", orderId: order1.id, position: 2, measurementSnapshotId: null, suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null, pocketOptionId: null, measurementMode: null, coatGarmentSelection: null, createdAt: order1.createdAt, updatedAt: order1.createdAt, syncStatus: "synced" },
    { id: "item-3a", orderId: order3.id, position: 1, measurementSnapshotId: null, suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null, pocketOptionId: null, measurementMode: null, coatGarmentSelection: null, createdAt: order3.createdAt, updatedAt: order3.createdAt, syncStatus: "synced" },
  ]);

  // ══════════════════════════════════════════════════════════════════
  // Seed one measurement snapshot (order1's default)
  // ══════════════════════════════════════════════════════════════════
  await db.measurementSnapshots.put({
    id: "snap-1",
    length: "40", shoulder: "18", sleeve: "24", armHole: "8", kohni: "12", neck: "16", chest: "40", waist: "36", hem: "20",
    shalwarLength: "40", pancha: "16", shalwarPocket: true, shalwarGheraReady: "30", note: null,
    coatLength: null, coatShoulder: null, coatChest: null, coatWaist: null, coatHipSeat: null, coatSleeve: null, coatArmHole: null, coatBicep: null, coatCuff: null, coatNeck: null, coatBackWidth: null, coatFrontLength: null,
    waistcoatLength: null, waistcoatShoulder: null, waistcoatChest: null, waistcoatWaist: null, waistcoatHipSeat: null, waistcoatArmHole: null, waistcoatNeck: null, waistcoatBackWidth: null, waistcoatFrontLength: null,
    isBackfilled: false, createdAt: order1.createdAt, syncStatus: "synced",
  });

  // ══════════════════════════════════════════════════════════════════
  // Seed measurements / coat measurements
  // ══════════════════════════════════════════════════════════════════
  await db.measurements.put({
    id: "meas-1", customerId: cust1.id, length: "40", shoulder: "18", sleeve: "24", armHole: "8", kohni: "12", neck: "16", chest: "40", waist: "36", hem: "20",
    shalwarLength: "40", pancha: "16", shalwarPocket: true, shalwarGheraReady: "30", note: null, updatedById: null, updatedAt: daysAgoIso(2), syncStatus: "synced",
  });
  await db.coatMeasurements.put({
    id: "coat-1", customerId: cust2.id, coatLength: "30", coatShoulder: "18", coatChest: "40", coatWaist: "36", coatHipSeat: "40", coatSleeve: "24", coatArmHole: "8", coatBicep: "12", coatCuff: "9", coatNeck: "16", coatBackWidth: "18", coatFrontLength: "30",
    waistcoatLength: null, waistcoatShoulder: null, waistcoatChest: null, waistcoatWaist: null, waistcoatHipSeat: null, waistcoatArmHole: null, waistcoatNeck: null, waistcoatBackWidth: null, waistcoatFrontLength: null,
    note: null, updatedById: null, updatedAt: daysAgoIso(1), syncStatus: "synced",
  });

  // ══════════════════════════════════════════════════════════════════
  // Seed design options — 2 active + 1 inactive POCKET, 1 active PATTI
  // ══════════════════════════════════════════════════════════════════
  await db.designOptions.bulkPut([
    { id: "opt-pocket-1", category: "POCKET", code: "P1", label: "Pocket One", sortOrder: 2, isActive: true },
    { id: "opt-pocket-2", category: "POCKET", code: "P2", label: "Pocket Two", sortOrder: 1, isActive: true },
    { id: "opt-pocket-3", category: "POCKET", code: "P3", label: "Pocket Three (inactive)", sortOrder: 3, isActive: false },
    { id: "opt-patti-1", category: "PATTI", code: "T1", label: "Patti One", sortOrder: 1, isActive: true },
  ]);

  // ══════════════════════════════════════════════════════════════════
  // Seed shop settings — one invalid defaultPrices key, fixed garment keys
  // ══════════════════════════════════════════════════════════════════
  await db.shopSettings.put({
    id: "settings-1",
    singleton: true,
    name: "Sui Dhaga Test Shop",
    phone: "03000000000",
    address: null,
    tagline: null,
    defaultPrices: { SIMPLE: "1200.00", GARAM_SILAI: "not-a-number", PRINCE_COAT: "6000.00", WAISTCOAT: "" },
    defaultAdvancePercent: "20",
    updatedAt: daysAgoIso(1),
  });

  // ══════════════════════════════════════════════════════════════════
  // 1. readOrderStatsLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("1. readOrderStatsLocally");
  const stats = await readOrderStatsLocally();
  check("dueTodayCount counts only order1 (delivery today, not delivered)", stats.dueTodayCount === 1);
  check("overdueCount counts only order2 (delivery yesterday, not delivered)", stats.overdueCount === 1);
  check("readyCount counts only order3 (status READY)", stats.readyCount === 1);
  check(
    "outstandingTotal sums order1 (500.00) + order3 (1000.00), excludes order2 (0 balance) and order4 (delivered)",
    stats.outstandingTotal === "1500.00"
  );

  // ══════════════════════════════════════════════════════════════════
  // 2. readRecentOrdersLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("2. readRecentOrdersLocally");
  const recentOrders = await readRecentOrdersLocally(8);
  check("returns all 4 seeded orders", recentOrders.length === 4);
  check("newest (order3, createdAt=now) comes first", recentOrders[0].id === order3.id);
  check("order3's customerName is resolved from the customers table", recentOrders[0].customerName === cust2.name);
  check("oldest (order4) comes last", recentOrders[recentOrders.length - 1].id === order4Delivered.id);
  const limited = await readRecentOrdersLocally(2);
  check("respects the limit argument", limited.length === 2);

  // ══════════════════════════════════════════════════════════════════
  // 3. readRecentCustomersLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("3. readRecentCustomersLocally");
  const recentCustomers = await readRecentCustomersLocally(6);
  check("excludes the soft-deleted customer", !recentCustomers.some((c) => c.id === cust3Deleted.id));
  check("returns the 2 active customers", recentCustomers.length === 2);
  check("most recently created (cust2) comes first", recentCustomers[0].id === cust2.id);

  // ══════════════════════════════════════════════════════════════════
  // 4. readShopSettingsLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("4. readShopSettingsLocally");
  const settings = await readShopSettingsLocally();
  check("returns the seeded singleton row", settings?.name === "Sui Dhaga Test Shop");

  // ══════════════════════════════════════════════════════════════════
  // 5. readAllCustomersLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("5. readAllCustomersLocally");
  const allCustomers = await readAllCustomersLocally();
  check("excludes the soft-deleted customer", !allCustomers.some((c) => c.id === cust3Deleted.id));
  check("sorted by name ascending (Ali before Babar)", allCustomers[0].id === cust1.id && allCustomers[1].id === cust2.id);
  const cust1Result = allCustomers.find((c) => c.id === cust1.id);
  check("cust1's orderCount is 3 (order1, order2, order4)", cust1Result.orderCount === 3);
  check("cust1's measurementUpdatedAt is populated from the measurements table", cust1Result.measurementUpdatedAt !== null);
  const cust2Result = allCustomers.find((c) => c.id === cust2.id);
  check("cust2's customerCode passes through as null (not yet synced)", cust2Result.customerCode === null);

  // ══════════════════════════════════════════════════════════════════
  // 6. readCustomerDetailLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("6. readCustomerDetailLocally");
  const detail = await readCustomerDetailLocally(cust1.id);
  check("returns the customer", detail?.customer.id === cust1.id);
  check("returns its measurement", detail?.measurement?.id === "meas-1");
  check("coatMeasurement is null (none seeded for cust1)", detail?.coatMeasurement === null);
  check("returns all 3 of cust1's orders", detail?.orders.length === 3);
  check("newest order (order2) comes first", detail?.orders[0].id === order2.id);
  const order1InDetail = detail?.orders.find((o) => o.id === order1.id);
  check("order1's itemCount is 2", order1InDetail?.itemCount === 2);
  const missingDetail = await readCustomerDetailLocally("no-such-customer");
  check("returns null for an unknown customer id", missingDetail === null);

  // ══════════════════════════════════════════════════════════════════
  // 7. readOrderBoardCountsLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("7. readOrderBoardCountsLocally");
  const boardCounts = await readOrderBoardCountsLocally();
  check("all = 4", boardCounts.all === 4);
  check("new = 1 (order1)", boardCounts.new === 1);
  check("overdue = 1 (order2)", boardCounts.overdue === 1);
  check("dueToday = 1 (order1)", boardCounts.dueToday === 1);
  check("stitching = 1 (order2)", boardCounts.stitching === 1);
  check("ready = 1 (order3)", boardCounts.ready === 1);
  check("outstanding = 2 (order1 + order3, order4 excluded as delivered)", boardCounts.outstanding === 2);
  check("delivered = 1 (order4)", boardCounts.delivered === 1);

  // ══════════════════════════════════════════════════════════════════
  // 8. readOrdersByTabLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("8. readOrdersByTabLocally");
  const outstandingTab = await readOrdersByTabLocally("outstanding");
  check("outstanding tab returns exactly order1 and order3", outstandingTab.length === 2 && outstandingTab.every((o) => o.id === order1.id || o.id === order3.id));
  check("order1 (has a delivery date) sorts before order3 (null, nulls last)", outstandingTab[0].id === order1.id);
  const allTab = await readOrdersByTabLocally("all");
  check("all tab returns every order with no filter", allTab.length === 4);
  const stitchingTab = await readOrdersByTabLocally("stitching");
  check("stitching tab returns only order2", stitchingTab.length === 1 && stitchingTab[0].id === order2.id);
  const deliveredTab = await readOrdersByTabLocally("delivered");
  check("delivered tab returns only order4", deliveredTab.length === 1 && deliveredTab[0].id === order4Delivered.id);
  check("delivered tab row resolves customer name/phone", deliveredTab[0].customerName === cust1.name && deliveredTab[0].customerPhonePrimary === cust1.phonePrimary);

  // ══════════════════════════════════════════════════════════════════
  // 9. readOrderDetailLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("9. readOrderDetailLocally");
  const orderDetail = await readOrderDetailLocally(order1.id);
  check("returns order1", orderDetail?.order.id === order1.id);
  check("resolves its default measurement snapshot", orderDetail?.defaultMeasurementSnapshot?.id === "snap-1");
  check("returns both of order1's items", orderDetail?.items.length === 2);
  const item1a = orderDetail?.items.find((i) => i.id === "item-1a");
  check("item-1a's pocketOption is resolved from the designOptions table", item1a?.pocketOption?.id === "opt-pocket-1");
  const item1b = orderDetail?.items.find((i) => i.id === "item-1b");
  check("item-1b has no pocketOption (none set)", item1b?.pocketOption === null);
  const missingOrderDetail = await readOrderDetailLocally("no-such-order");
  check("returns null for an unknown order id", missingOrderDetail === null);

  // ══════════════════════════════════════════════════════════════════
  // 10. readMeasurementLocally / readCoatMeasurementLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("10. readMeasurementLocally / readCoatMeasurementLocally");
  check("readMeasurementLocally finds cust1's measurement", (await readMeasurementLocally(cust1.id))?.id === "meas-1");
  check("readMeasurementLocally returns null for a customer with none", (await readMeasurementLocally(cust2.id)) === null);
  check("readCoatMeasurementLocally finds cust2's coat measurement", (await readCoatMeasurementLocally(cust2.id))?.id === "coat-1");
  check("readCoatMeasurementLocally returns null for a customer with none", (await readCoatMeasurementLocally(cust1.id)) === null);

  // ══════════════════════════════════════════════════════════════════
  // 11. readDesignOptionsLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("11. readDesignOptionsLocally");
  const pocketOptions = await readDesignOptionsLocally("POCKET");
  check("excludes the inactive option", !pocketOptions.some((o) => o.id === "opt-pocket-3"));
  check("returns the 2 active options, sorted by sortOrder", pocketOptions.length === 2 && pocketOptions[0].id === "opt-pocket-2" && pocketOptions[1].id === "opt-pocket-1");
  const pattiOptions = await readDesignOptionsLocally("PATTI");
  check("a different category returns its own options only", pattiOptions.length === 1 && pattiOptions[0].id === "opt-patti-1");
  const panchaOptions = await readDesignOptionsLocally("PANCHA");
  check("a category with no rows returns an empty array, not an error", panchaOptions.length === 0);

  // ══════════════════════════════════════════════════════════════════
  // 12. readDefaultPricesLocally / readDefaultGarmentPricesLocally
  // ══════════════════════════════════════════════════════════════════
  console.log("12. readDefaultPricesLocally / readDefaultGarmentPricesLocally");
  const defaultPrices = await readDefaultPricesLocally();
  check("keeps the valid SIMPLE price", defaultPrices.SIMPLE === "1200.00");
  check("drops the invalid GARAM_SILAI value rather than trusting it", defaultPrices.GARAM_SILAI === undefined);
  const defaultGarmentPrices = await readDefaultGarmentPricesLocally();
  check("keeps the valid PRINCE_COAT price", defaultGarmentPrices.PRINCE_COAT === "6000.00");
  check("falls back to the default WAISTCOAT price (stored value was an empty string, invalid)", defaultGarmentPrices.WAISTCOAT === "3000.00");
} catch (err) {
  console.error("Unexpected error during test:", err);
  failures++;
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll checks passed.");
  process.exit(0);
}
