// Regression test for the offline-completion task's Combined New
// Customer + Order item: order-form.tsx's submitNewCustomerOrderOffline
// (mode="new" offline fallback) composes two already-shipped, already-
// tested primitives — enqueueCreateCustomer then enqueueCreateOrder(
// customerResult.id, formData) — rather than introducing a new atomic
// sync op. This is safe only because:
//   1. enqueueCreateCustomer generates the customer's id client-side
//      (crypto.randomUUID()) as the PERMANENT id, never remapped after
//      sync — so enqueueCreateOrder can reference it immediately, before
//      the customer has ever reached the server.
//   2. The sync queue processor's selectNextPendingItem is a strict
//      FIFO-by-createdAt drain (no dependency graph) — since the
//      customer is always enqueued strictly before the order in this
//      flow, its createdAt is always earlier, so it is always selected
//      and attempted first, every time, without needing any explicit
//      dependency tracking.
//
// This test exercises the REAL production enqueueCreateCustomer/
// enqueueCreateOrder/selectNextPendingItem functions directly via `tsx`
// against fake-indexeddb — not a hand-copy of the composition logic.
//
// Run via: npx tsx test-upgrade-offline-customer-and-order-compose.mjs
import "fake-indexeddb/auto";

if (typeof globalThis.window === "undefined") {
  globalThis.window = globalThis;
}

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}

const dbModule = await loadDefault("./src/lib/offline/db.ts");
const syncEngine = await loadDefault("./src/lib/offline/sync-engine.ts");
const { getOfflineDb } = dbModule;
const { enqueueCreateCustomer, enqueueCreateOrder, selectNextPendingItem } = syncEngine;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

function buildOrderFormData(totalAmount, advanceAmount) {
  const fd = new FormData();
  fd.set("orderDate", new Date().toISOString().slice(0, 10));
  fd.set("totalAmount", totalAmount);
  fd.set("advanceAmount", advanceAmount);
  fd.set("kameezQuantity", "1");
  fd.set("suitType", "SIMPLE");
  fd.set("collarType", "POINT");
  return fd;
}

try {
  const db = getOfflineDb();
  await db.open();

  // ══════════════════════════════════════════════════════════════════
  // 1. Compose exactly like submitNewCustomerOrderOffline does
  // ══════════════════════════════════════════════════════════════════
  console.log("1. enqueueCreateCustomer -> enqueueCreateOrder(customer.id, ...) composition");
  const customerResult = await enqueueCreateCustomer({
    name: "Combined Create Test Customer",
    phonePrimary: "03001239999",
    phoneSecondary: "",
    address: "",
  });
  check("customer queued successfully", customerResult.queued === true);
  check("customer has a real generated id", typeof customerResult.id === "string" && customerResult.id.length > 0);

  const orderResult = await enqueueCreateOrder(customerResult.id, buildOrderFormData("2000.00", "500.00"));
  check("order queued successfully, referencing the not-yet-synced customer id", orderResult.queued === true);
  check("order has a real generated id", typeof orderResult.id === "string" && orderResult.id.length > 0);

  // ══════════════════════════════════════════════════════════════════
  // 2. The order's local row actually points at the customer's
  //    PERMANENT client-generated id (no remapping needed/possible)
  // ══════════════════════════════════════════════════════════════════
  console.log("2. The local order row references the customer's permanent id directly");
  const localOrder = await db.orders.get(orderResult.id);
  check("order.customerId matches the customer's id exactly", localOrder?.customerId === customerResult.id);
  const localCustomer = await db.customers.get(customerResult.id);
  check("the customer row itself exists locally, still pending", !!localCustomer && localCustomer.syncStatus === "pending");

  // ══════════════════════════════════════════════════════════════════
  // 3. Both queue items are pending, and FIFO-by-createdAt guarantees
  //    the customer create is always selected/attempted BEFORE the
  //    order create — the actual safety property this composition
  //    relies on instead of a dependency graph.
  // ══════════════════════════════════════════════════════════════════
  console.log("3. FIFO-by-createdAt ordering: customer create is always selected before the order create");
  const allQueueItems = await db.syncQueue.toArray();
  const customerCreateItem = allQueueItems.find(
    (i) => i.op === "CREATE_CUSTOMER" && i.payload?.name === "Combined Create Test Customer"
  );
  const orderCreateItem = allQueueItems.find((i) => i.op === "CREATE_ORDER" && i.payload?.customerId === customerResult.id);
  check("both queue items exist and are pending", customerCreateItem?.status === "pending" && orderCreateItem?.status === "pending");
  check(
    "the customer create item's createdAt is strictly earlier than the order create item's",
    customerCreateItem.createdAt < orderCreateItem.createdAt
  );

  const pendingItems = allQueueItems.filter((i) => i.status === "pending");
  const firstSelected = selectNextPendingItem(pendingItems);
  check("selectNextPendingItem picks the CUSTOMER create first", firstSelected?.id === customerCreateItem.id);

  const remainingAfterFirst = pendingItems.filter((i) => i.id !== firstSelected.id);
  const secondSelected = selectNextPendingItem(remainingAfterFirst);
  check("selectNextPendingItem picks the ORDER create second, once the customer item is removed", secondSelected?.id === orderCreateItem.id);

  // ══════════════════════════════════════════════════════════════════
  // 4. A rejected order (e.g. advance > total) never leaves a dangling
  //    order row behind, even though its customer is already queued
  // ══════════════════════════════════════════════════════════════════
  console.log("4. An invalid order attempt after a valid customer enqueue is rejected cleanly");
  const customer2 = await enqueueCreateCustomer({
    name: "Second Combined Create Customer",
    phonePrimary: "03001238888",
    phoneSecondary: "",
    address: "",
  });
  check("second customer queued", customer2.queued === true);
  const orderCountBefore = (await db.orders.toArray()).length;
  const badOrder = await enqueueCreateOrder(customer2.id, buildOrderFormData("1000.00", "5000.00"));
  check("over-advance order rejected", badOrder.queued === false && badOrder.reason === "invalid-input");
  check("no dangling order row was created", (await db.orders.toArray()).length === orderCountBefore);
  const custAfterBadOrder = await db.customers.get(customer2.id);
  check("the customer itself is unaffected and still pending", custAfterBadOrder?.syncStatus === "pending");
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
