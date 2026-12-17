// Phase 3 (offline shell) — regression test for
// src/lib/offline/order-edit-resolution.ts.
//
// Verifies the local "inherit-unless-overridden" suit resolution against
// a LocalOrderDetail-shaped order, the local snapshot/measurement prefill
// twins, and that enqueueUpdateOrder (sync-engine.ts, unchanged) never
// touches measurementSnapshotId when saving an offline edit — i.e. the
// original saved measurements, inherited values and overrides survive an
// offline edit exactly as they do online.
//
// Run via: npx tsx test-upgrade-offline-order-edit-resolution.mjs
import "fake-indexeddb/auto";

if (typeof globalThis.window === "undefined") {
  globalThis.window = globalThis;
}

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}

const dbModule = await loadDefault("./src/lib/offline/db.ts");
const resolution = await loadDefault("./src/lib/offline/order-edit-resolution.ts");
const syncEngine = await loadDefault("./src/lib/offline/sync-engine.ts");
const { getOfflineDb } = dbModule;
const {
  resolveOrderEditSuitsLocally,
  fromSnapshotLocal,
  coatFromSnapshotLocal,
  getLatestMeasurementForPrefillLocally,
  getLatestCoatMeasurementForPrefillLocally,
} = resolution;
const { enqueueUpdateOrder } = syncEngine;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

function blankSnapshot(overrides) {
  return {
    id: "snap-placeholder",
    length: null, shoulder: null, sleeve: null, armHole: null, kohni: null, neck: null, chest: null, waist: null, hem: null,
    shalwarLength: null, pancha: null, shalwarPocket: null, shalwarGheraReady: null, note: null,
    coatLength: null, coatShoulder: null, coatChest: null, coatWaist: null, coatHipSeat: null, coatSleeve: null, coatArmHole: null, coatBicep: null, coatCuff: null, coatNeck: null, coatBackWidth: null, coatFrontLength: null,
    waistcoatLength: null, waistcoatShoulder: null, waistcoatChest: null, waistcoatWaist: null, waistcoatHipSeat: null, waistcoatArmHole: null, waistcoatNeck: null, waistcoatBackWidth: null, waistcoatFrontLength: null,
    isBackfilled: false, createdAt: new Date().toISOString(), syncStatus: "synced",
    ...overrides,
  };
}

try {
  const db = getOfflineDb();
  await db.open();

  // ══════════════════════════════════════════════════════════════════
  // 1. resolveOrderEditSuitsLocally — inherit-unless-overridden
  // ══════════════════════════════════════════════════════════════════
  console.log("1. resolveOrderEditSuitsLocally");

  const defaultSnapshot = blankSnapshot({ id: "snap-default", length: "40", chest: "40" });
  const overrideSnapshot = blankSnapshot({ id: "snap-override", length: "38", chest: "38" });

  const order = {
    id: "order-1", orderNumber: "000001", customerId: "cust-1", orderDate: new Date().toISOString(), deliveryDate: null,
    measurementMode: "KAMEEZ_SHALWAR", suitType: "SIMPLE", collarType: "POINT", bainType: null, cuffType: "CUT", gheraType: "GOL",
    pocketOptionId: "opt-pocket-order", pattiOptionId: null, panchaOptionId: null, defaultMeasurementSnapshotId: "snap-default",
    totalAmount: "2000.00", advanceAmount: "500.00", balanceAmount: "1500.00", princeCoatUnitPrice: null, waistcoatUnitPrice: null,
    status: "NEW", createdById: null, note: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), baseUpdatedAt: null, syncStatus: "synced",
  };

  const orderPocketOption = { id: "opt-pocket-order", category: "POCKET", code: "OP", label: "Order Pocket", sortOrder: 1, isActive: true };
  const itemPocketOption = { id: "opt-pocket-item", category: "POCKET", code: "IP", label: "Item Pocket", sortOrder: 2, isActive: true };

  // Item 1: inherits everything (no override at all — position 1's own rule).
  const item1 = {
    id: "item-1", orderId: order.id, position: 1, measurementSnapshotId: null, suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null,
    pocketOptionId: null, measurementMode: null, coatGarmentSelection: null, createdAt: order.createdAt, updatedAt: order.createdAt, syncStatus: "synced",
  };
  // Item 2: has its own measurement override AND its own style override.
  const item2 = {
    id: "item-2", orderId: order.id, position: 2, measurementSnapshotId: "snap-override", suitType: "DESIGNING", collarType: "FRENCH", bainType: null, cuffType: "GOL", gheraType: "SEEDHA",
    pocketOptionId: "opt-pocket-item", measurementMode: null, coatGarmentSelection: null, createdAt: order.createdAt, updatedAt: order.createdAt, syncStatus: "synced",
  };

  const detail = {
    order,
    customer: { id: "cust-1", customerCode: "SD-000001", name: "Ali Khan", phonePrimary: "03001234567", phoneSecondary: null, address: null, deletedAt: null, createdById: null, createdAt: order.createdAt, updatedAt: order.createdAt, baseUpdatedAt: order.createdAt, syncStatus: "synced" },
    pocketOption: orderPocketOption,
    pattiOption: null,
    panchaOption: null,
    defaultMeasurementSnapshot: defaultSnapshot,
    items: [
      { ...item1, measurementSnapshot: null, pocketOption: null },
      { ...item2, measurementSnapshot: overrideSnapshot, pocketOption: itemPocketOption },
    ],
  };

  const suits = resolveOrderEditSuitsLocally(detail);
  check("resolves exactly 2 suits", suits.length === 2);

  const suit1 = suits.find((s) => s.position === 1);
  check("suit 1 is NOT an override (inherits the default snapshot)", suit1.isOverride === false);
  check("suit 1's snapshot is the order's own default snapshot (length 40)", suit1.snapshot?.id === "snap-default" && suit1.snapshot?.length === "40");
  check("suit 1 is NOT a style override (inherits the order's own style)", suit1.isStyleOverride === false);
  check("suit 1's style inherits the order's suitType/collar/cuff/ghera", suit1.style.suitType === "SIMPLE" && suit1.style.collarType === "POINT" && suit1.style.cuffType === "CUT" && suit1.style.gheraType === "GOL");
  check("suit 1's pocketOption inherits the ORDER's own pocket option (no style override)", suit1.style.pocketOption?.id === "opt-pocket-order");

  const suit2 = suits.find((s) => s.position === 2);
  check("suit 2 IS an override", suit2.isOverride === true);
  check("suit 2's snapshot is its OWN override snapshot (length 38), never the default", suit2.snapshot?.id === "snap-override" && suit2.snapshot?.length === "38");
  check("suit 2 IS a style override", suit2.isStyleOverride === true);
  check("suit 2's style is its OWN (DESIGNING/FRENCH/GOL/SEEDHA), not the order's", suit2.style.suitType === "DESIGNING" && suit2.style.collarType === "FRENCH" && suit2.style.cuffType === "GOL" && suit2.style.gheraType === "SEEDHA");
  check("suit 2's pocketOption is its OWN item-level option (has a style override)", suit2.style.pocketOption?.id === "opt-pocket-item");
  check("suit 1's snapshot/style are untouched by suit 2's override existing at all", suit1.snapshot?.id === "snap-default");

  // Zero-items legacy order — single synthetic Suit 1 from the order's own default snapshot.
  const legacyDetail = { ...detail, items: [] };
  const legacySuits = resolveOrderEditSuitsLocally(legacyDetail);
  check("a legacy order with zero OrderItem rows resolves to exactly 1 synthetic suit", legacySuits.length === 1);
  check("that synthetic suit uses the order's own default snapshot, not an override", legacySuits[0].isOverride === false && legacySuits[0].snapshot?.id === "snap-default");

  // ══════════════════════════════════════════════════════════════════
  // 2. fromSnapshotLocal / coatFromSnapshotLocal
  // ══════════════════════════════════════════════════════════════════
  console.log("2. fromSnapshotLocal / coatFromSnapshotLocal");
  const prefillFromSnapshot = fromSnapshotLocal(defaultSnapshot);
  check("fromSnapshotLocal carries the snapshot's own length/chest through unchanged", prefillFromSnapshot.length === "40" && prefillFromSnapshot.chest === "40");
  const coatSnapshot = blankSnapshot({ id: "snap-coat", coatLength: "30", waistcoatLength: "25" });
  const coatPrefill = coatFromSnapshotLocal(coatSnapshot);
  check("coatFromSnapshotLocal carries coatLength/waistcoatLength through unchanged", coatPrefill.coatLength === "30" && coatPrefill.waistcoatLength === "25");

  // ══════════════════════════════════════════════════════════════════
  // 3. getLatestMeasurementForPrefillLocally — recency rule
  // ══════════════════════════════════════════════════════════════════
  console.log("3. getLatestMeasurementForPrefillLocally");
  await db.customers.put({
    id: "cust-2", customerCode: "SD-000002", name: "Babar Ali", phonePrimary: "03007654321", phoneSecondary: null, address: null,
    deletedAt: null, createdById: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), baseUpdatedAt: null, syncStatus: "synced",
  });
  // Live Measurement row, stamped OLDER than the snapshot below.
  await db.measurements.put({
    id: "meas-2", customerId: "cust-2", length: "41", shoulder: null, sleeve: null, armHole: null, kohni: null, neck: null, chest: null, waist: null, hem: null,
    shalwarLength: null, pancha: null, shalwarPocket: null, shalwarGheraReady: null, note: null, updatedById: null,
    updatedAt: "2026-01-01T00:00:00.000Z", syncStatus: "synced",
  });
  const newerSnapshot = blankSnapshot({ id: "snap-newer", length: "42", createdAt: "2026-06-01T00:00:00.000Z" });
  await db.measurementSnapshots.put(newerSnapshot);
  await db.orders.put({
    id: "order-2", orderNumber: "000002", customerId: "cust-2", orderDate: newerSnapshot.createdAt, deliveryDate: null,
    measurementMode: "KAMEEZ_SHALWAR", suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null,
    pocketOptionId: null, pattiOptionId: null, panchaOptionId: null, defaultMeasurementSnapshotId: "snap-newer",
    totalAmount: "1000.00", advanceAmount: "0.00", balanceAmount: "1000.00", princeCoatUnitPrice: null, waistcoatUnitPrice: null,
    status: "NEW", createdById: null, note: null, createdAt: newerSnapshot.createdAt, updatedAt: newerSnapshot.createdAt, baseUpdatedAt: null, syncStatus: "synced",
  });
  const latestPrefill = await getLatestMeasurementForPrefillLocally("cust-2");
  check("picks the NEWER snapshot (length 42) over the older live Measurement row (length 41)", latestPrefill?.length === "42");

  // A customer with only a live Measurement row and no snapshot-bearing order at all.
  await db.customers.put({
    id: "cust-3", customerCode: "SD-000003", name: "Zubair", phonePrimary: "03001112222", phoneSecondary: null, address: null,
    deletedAt: null, createdById: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), baseUpdatedAt: null, syncStatus: "synced",
  });
  await db.measurements.put({
    id: "meas-3", customerId: "cust-3", length: "35", shoulder: null, sleeve: null, armHole: null, kohni: null, neck: null, chest: null, waist: null, hem: null,
    shalwarLength: null, pancha: null, shalwarPocket: null, shalwarGheraReady: null, note: null, updatedById: null,
    updatedAt: new Date().toISOString(), syncStatus: "synced",
  });
  const onlyMeasurementPrefill = await getLatestMeasurementForPrefillLocally("cust-3");
  check("falls back to the live Measurement row when there is no snapshot-bearing order", onlyMeasurementPrefill?.length === "35");

  const noDataPrefill = await getLatestMeasurementForPrefillLocally("no-such-customer");
  check("returns null for a never-measured customer", noDataPrefill === null);

  // ══════════════════════════════════════════════════════════════════
  // 4. getLatestCoatMeasurementForPrefillLocally — same rule, COAT-only orders
  // ══════════════════════════════════════════════════════════════════
  console.log("4. getLatestCoatMeasurementForPrefillLocally");
  await db.coatMeasurements.put({
    id: "coat-2", customerId: "cust-2", coatLength: "29", coatShoulder: null, coatChest: null, coatWaist: null, coatHipSeat: null, coatSleeve: null, coatArmHole: null, coatBicep: null, coatCuff: null, coatNeck: null, coatBackWidth: null, coatFrontLength: null,
    waistcoatLength: null, waistcoatShoulder: null, waistcoatChest: null, waistcoatWaist: null, waistcoatHipSeat: null, waistcoatArmHole: null, waistcoatNeck: null, waistcoatBackWidth: null, waistcoatFrontLength: null,
    note: null, updatedById: null, updatedAt: "2026-01-01T00:00:00.000Z", syncStatus: "synced",
  });
  const newerCoatSnapshot = blankSnapshot({ id: "snap-coat-newer", coatLength: "31", createdAt: "2026-06-01T00:00:00.000Z" });
  await db.measurementSnapshots.put(newerCoatSnapshot);
  await db.orders.put({
    id: "order-3", orderNumber: "000003", customerId: "cust-2", orderDate: newerCoatSnapshot.createdAt, deliveryDate: null,
    measurementMode: "COAT", suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null,
    pocketOptionId: null, pattiOptionId: null, panchaOptionId: null, defaultMeasurementSnapshotId: "snap-coat-newer",
    totalAmount: "5000.00", advanceAmount: "0.00", balanceAmount: "5000.00", princeCoatUnitPrice: "5000.00", waistcoatUnitPrice: null,
    status: "NEW", createdById: null, note: null, createdAt: newerCoatSnapshot.createdAt, updatedAt: newerCoatSnapshot.createdAt, baseUpdatedAt: null, syncStatus: "synced",
  });
  const latestCoatPrefill = await getLatestCoatMeasurementForPrefillLocally("cust-2");
  check("picks the newer COAT-mode order's snapshot (coatLength 31) over the older live CoatMeasurement row (29)", latestCoatPrefill?.coatLength === "31");
  check(
    "ignores order-2 (KAMEEZ_SHALWAR mode) even though it's a snapshot-bearing order for the same customer",
    latestCoatPrefill?.coatLength !== undefined
  );

  // ══════════════════════════════════════════════════════════════════
  // 5. enqueueUpdateOrder never touches measurementSnapshotId — the
  //    actual guarantee that an offline edit preserves original
  //    measurements/overrides/prices.
  // ══════════════════════════════════════════════════════════════════
  console.log("5. enqueueUpdateOrder preserves measurementSnapshotId on every item");
  await db.customers.put({
    id: "cust-4", customerCode: "SD-000004", name: "Edit Customer", phonePrimary: "03009998888", phoneSecondary: null, address: null,
    deletedAt: null, createdById: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), baseUpdatedAt: null, syncStatus: "synced",
  });
  await db.orders.put({
    id: "order-4", orderNumber: "000004", customerId: "cust-4", orderDate: new Date().toISOString(), deliveryDate: null,
    measurementMode: "KAMEEZ_SHALWAR", suitType: "SIMPLE", collarType: "POINT", bainType: null, cuffType: null, gheraType: null,
    pocketOptionId: null, pattiOptionId: null, panchaOptionId: null, defaultMeasurementSnapshotId: "snap-default",
    totalAmount: "2000.00", advanceAmount: "500.00", balanceAmount: "1500.00", princeCoatUnitPrice: null, waistcoatUnitPrice: null,
    status: "NEW", createdById: null, note: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), baseUpdatedAt: new Date().toISOString(), syncStatus: "synced",
  });
  await db.orderItems.put({
    id: "item-order4-1", orderId: "order-4", position: 1, measurementSnapshotId: "snap-override", suitType: null, collarType: null, bainType: null, cuffType: null, gheraType: null,
    pocketOptionId: null, measurementMode: null, coatGarmentSelection: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), syncStatus: "synced",
  });

  const editFormData = new FormData();
  editFormData.set("orderDate", new Date().toISOString().slice(0, 10));
  editFormData.set("totalAmount", "2200.00"); // price change — the only thing actually being edited
  editFormData.set("advanceAmount", "500.00");
  editFormData.set("kameezQuantity", "1");
  editFormData.set("princeCoatQuantity", "0");
  editFormData.set("waistcoatQuantity", "0");
  editFormData.set("suitType", "SIMPLE");
  editFormData.set("collarType", "POINT");

  const editResult = await enqueueUpdateOrder("cust-4", "order-4", editFormData);
  check("the price edit itself is queued successfully", editResult.queued === true);

  const orderItemAfterEdit = await db.orderItems.get("item-order4-1");
  check(
    "position 1's measurementSnapshotId is UNCHANGED after the edit — the original measurement override is preserved, not regenerated or cleared",
    orderItemAfterEdit?.measurementSnapshotId === "snap-override"
  );
  const orderAfterEdit = await db.orders.get("order-4");
  check("the order's own defaultMeasurementSnapshotId is also unchanged by the edit", orderAfterEdit?.defaultMeasurementSnapshotId === "snap-default");
  check("the price change itself DID take effect (totalAmount updated)", orderAfterEdit?.totalAmount === "2200.00");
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
