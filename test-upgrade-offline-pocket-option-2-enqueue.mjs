// Regression test for the Pocket Type "up to 2 selections per suit"
// upgrade on the OFFLINE enqueue path specifically — the one leg the
// existing test-upgrade-pocket-option-2.mjs does NOT cover: it tests
// validateOrderInput/buildOrderCreateData/buildOrderUpdateData (shared by
// the online action and the offline sync-apply route) and
// resolveOrderEditSuitsLocally (offline EDIT display), but never
// enqueueCreateOrder/enqueueUpdateOrder themselves — the functions that
// write the LOCAL Dexie mirror the moment an admin saves while offline,
// before any sync has happened.
//
// Exercises the REAL production enqueueCreateOrder/enqueueUpdateOrder/
// processSyncQueue directly via `tsx` against fake-indexeddb, with
// global.fetch stubbed (no real server/network) — same established
// pattern as test-upgrade-offline-create-order-garments.mjs.
//
// Run via: npx tsx test-upgrade-offline-pocket-option-2-enqueue.mjs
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
const { enqueueCreateOrder, enqueueUpdateOrder, processSyncQueue } = syncEngine;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

const POCKET_A = "test-pocket-a-id";
const POCKET_B = "test-pocket-b-id";
const POCKET_C = "test-pocket-c-id";

function buildOrderFormData({ pocketOptionId, pocketOptionId2, item2PocketOptionId, item2PocketOptionId2 } = {}) {
  const fd = new FormData();
  fd.set("orderDate", new Date().toISOString().slice(0, 10));
  fd.set("totalAmount", "1000.00");
  fd.set("advanceAmount", "0.00");
  fd.set("kameezQuantity", "2");
  fd.set("suitType", "SIMPLE");
  fd.set("collarType", "POINT");
  if (pocketOptionId) fd.set("pocketOptionId", pocketOptionId);
  if (pocketOptionId2) fd.set("pocketOptionId2", pocketOptionId2);
  // Suit 2 gets its own independent style override, including its own
  // independent Pocket Type pair — same "never conflated with the
  // order-level pair" rule the rest of this feature already follows.
  fd.set("item.2.suitType", "SIMPLE");
  fd.set("item.2.collarType", "POINT");
  if (item2PocketOptionId) fd.set("item.2.pocketOptionId", item2PocketOptionId);
  if (item2PocketOptionId2) fd.set("item.2.pocketOptionId2", item2PocketOptionId2);
  return fd;
}

try {
  const db = getOfflineDb();
  await db.open();

  // ══════════════════════════════════════════════════════════════════
  // 1. enqueueCreateOrder — ONE pocket selection (order-level), second
  //    slot omitted. Must save locally with the second slot NULL, never
  //    silently required.
  // ══════════════════════════════════════════════════════════════════
  console.log("1. enqueueCreateOrder — one Pocket Type selected, second omitted");
  const oneOnly = await enqueueCreateOrder("test-customer-pocket2-1", buildOrderFormData({ pocketOptionId: POCKET_A }));
  check("order queued successfully", oneOnly.queued === true);
  const oneOnlyOrder = await db.orders.get(oneOnly.id);
  check("local order has pocketOptionId set", oneOnlyOrder?.pocketOptionId === POCKET_A);
  check("local order's pocketOptionId2 is null, not required", oneOnlyOrder?.pocketOptionId2 === null);

  // ══════════════════════════════════════════════════════════════════
  // 2. enqueueCreateOrder — TWO distinct pocket selections, both at
  //    order level and at a suit-2 style override, must both persist
  //    locally.
  // ══════════════════════════════════════════════════════════════════
  console.log("2. enqueueCreateOrder — two distinct Pocket Types selected (order-level and suit-2 override)");
  const twoSelected = await enqueueCreateOrder(
    "test-customer-pocket2-2",
    buildOrderFormData({
      pocketOptionId: POCKET_A,
      pocketOptionId2: POCKET_B,
      item2PocketOptionId: POCKET_B,
      item2PocketOptionId2: POCKET_C,
    })
  );
  check("order queued successfully", twoSelected.queued === true);
  const twoSelectedOrder = await db.orders.get(twoSelected.id);
  check("local order has both pocketOptionId and pocketOptionId2 set", twoSelectedOrder?.pocketOptionId === POCKET_A && twoSelectedOrder?.pocketOptionId2 === POCKET_B);

  const twoSelectedItems = await db.orderItems.where("orderId").equals(twoSelected.id).sortBy("position");
  const suit2 = twoSelectedItems.find((i) => i.position === 2);
  check("suit 2's own style override carries both pocketOptionId and pocketOptionId2", suit2?.pocketOptionId === POCKET_B && suit2?.pocketOptionId2 === POCKET_C);

  // ══════════════════════════════════════════════════════════════════
  // 3. A successful CREATE_ORDER sync sends BOTH pocket fields to the
  //    server untouched — the raw FormData fields are relayed as-is,
  //    same guarantee every other field already has.
  // ══════════════════════════════════════════════════════════════════
  console.log("3. processSyncQueue relays both pocketOptionId/pocketOptionId2 fields to the server untouched");
  const realFetch = globalThis.fetch;
  let sentFormData = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("/api/sync/order-create")) {
      // CREATE_ORDER's body is a real FormData, not JSON — see
      // sync-engine.ts's requestFor()/sendQueueItem() comments. Reading
      // it as JSON here would throw on the FormData object itself.
      sentFormData = init.body;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, id: twoSelected.id, orderNumber: "ORD-POCKET2-TEST", updatedAt: new Date().toISOString() }),
      };
    }
    throw new Error(`Unexpected fetch in this test: ${url}`);
  };
  try {
    const processResult = await processSyncQueue();
    check("processSyncQueue dispatched the two-pocket order", processResult.syncedCount >= 1);
  } finally {
    globalThis.fetch = realFetch;
  }
  check("the outgoing sync payload carries pocketOptionId", sentFormData?.get("pocketOptionId") === POCKET_A);
  check("the outgoing sync payload carries pocketOptionId2", sentFormData?.get("pocketOptionId2") === POCKET_B);
  check(
    "the outgoing sync payload's item.2 fields carry both pocket slots",
    sentFormData?.get("item.2.pocketOptionId") === POCKET_B && sentFormData?.get("item.2.pocketOptionId2") === POCKET_C
  );

  const orderAfterSync = await db.orders.get(twoSelected.id);
  check("after sync, the local order row still carries both pocket selections", orderAfterSync?.pocketOptionId === POCKET_A && orderAfterSync?.pocketOptionId2 === POCKET_B);

  // ══════════════════════════════════════════════════════════════════
  // 4. enqueueUpdateOrder — editing an order to ADD a second selection,
  //    and editing one back down to a single selection (must explicitly
  //    clear the second slot locally, never leave it stale).
  // ══════════════════════════════════════════════════════════════════
  console.log("4. enqueueUpdateOrder — adding and removing the second Pocket Type selection");
  const editedToTwo = await enqueueUpdateOrder(
    "test-customer-pocket2-1",
    oneOnly.id,
    (() => {
      const fd = buildOrderFormData({ pocketOptionId: POCKET_A, pocketOptionId2: POCKET_C });
      fd.set("baseUpdatedAt", oneOnlyOrder.updatedAt);
      return fd;
    })()
  );
  check("update queued successfully (adding a second selection)", editedToTwo.queued === true);
  const afterAdd = await db.orders.get(oneOnly.id);
  check("local order now carries the newly-added second selection", afterAdd?.pocketOptionId2 === POCKET_C);

  const editedBackToOne = await enqueueUpdateOrder(
    "test-customer-pocket2-1",
    oneOnly.id,
    (() => {
      const fd = buildOrderFormData({ pocketOptionId: POCKET_A });
      fd.set("baseUpdatedAt", afterAdd.updatedAt);
      return fd;
    })()
  );
  check("update queued successfully (removing the second selection)", editedBackToOne.queued === true);
  const afterRemove = await db.orders.get(oneOnly.id);
  check("local order's second selection is explicitly cleared back to null, not left stale", afterRemove?.pocketOptionId2 === null);

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
} catch (err) {
  console.error("Unexpected error during test:", err);
  failures++;
}
process.exit(failures > 0 ? 1 : 0);
