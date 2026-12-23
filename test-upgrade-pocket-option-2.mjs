// Regression test for the Pocket Type "up to 2 selections per suit"
// upgrade (pocketOptionId2, additive nullable second FK — Order and
// OrderItem). Exercises the REAL production modules directly (not a
// reimplementation):
//   - order-actions.ts's validateOrderInput — order-level AND per-suit
//     (position 2+ style override) validation, including the new
//     "must be 2 DISTINCT options" rule (pocketSelectionIsValid).
//   - order-build.ts's buildOrderCreateData/buildOrderUpdateData/
//     newOrderItemFields/updatedOrderItemFields — correct connect/
//     disconnect Prisma payload shape for the second slot, including the
//     update-must-explicitly-clear-what-create-can-omit distinction an
//     earlier round of this same feature got right for the first slot.
//   - A real end-to-end Prisma write+read confirming pocketOptionId2
//     persists and resolves correctly off a real order/order item.
//   - work-order-style-labels.ts's combinedPocketLabel — the online
//     detail page's and the offline detail view's shared joiner.
//   - offline order-edit-resolution.ts's resolveOrderEditSuitsLocally —
//     pocketOption2 inherits from the order when no style override, and
//     uses its own item-level pocketOption2 when one exists — same rule
//     as the existing (first-slot) pocketOption already follows.
//
// Run via: npx tsx test-upgrade-pocket-option-2.mjs
// (Direct TS import, same established pattern as
// test-upgrade-create-customer-order-return-contract.mjs /
// test-upgrade-order-total-online-offline-consistency.mjs — order-actions.ts
// has no next/headers cookies() call anywhere in validateOrderInput's own
// path, only customer-order-actions.ts's requireSession()/getSession()
// wrapper does, so this is safely importable outside a real request.)
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(path.join(PROJECT_ROOT, ".env.test"));

const { assertTestDatabase } = await import("./scripts/lib/test-db-guard.mjs");
assertTestDatabase(process.env.DATABASE_URL);

async function loadDefault(relPath) {
  const mod = await import(relPath);
  return mod.default ?? mod;
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

// Multi-tenancy — every fixture below belongs to the test
// database's one shop. Resolved once here rather than repeated at
// each create; see scripts/lib/test-shop.mjs.
const { getTestShopId } = await import("./scripts/lib/test-shop.mjs");
const TEST_SHOP_ID = await getTestShopId(prisma);

const orderActions = await loadDefault("./src/lib/order-actions.ts");
const { validateOrderInput } = orderActions;

const orderBuild = await loadDefault("./src/lib/order-build.ts");
const { buildOrderCreateData, buildOrderUpdateData, newOrderItemFields, updatedOrderItemFields } = orderBuild;

const { combinedPocketLabel } = await loadDefault("./src/lib/work-order-style-labels.ts");
const { resolveOrderEditSuitsLocally } = await loadDefault("./src/lib/offline/order-edit-resolution.ts");

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

const suffix = Date.now();
let customerId = null;
let pocketA = null;
let pocketB = null;
let pocketC = null;
const orderIds = [];

function baseOrderFields() {
  return {
    orderDate: new Date().toISOString().slice(0, 10),
    totalAmount: "1000.00",
    advanceAmount: "0.00",
    kameezQuantity: "1",
    princeCoatQuantity: "0",
    waistcoatQuantity: "0",
    collarType: "POINT",
  };
}

function buildFormData(fields) {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null) fd.set(key, value);
  }
  return fd;
}

try {
  // ── Setup: a customer + 3 active POCKET design options ───────────────
  const customer = await prisma.customer.create({
    data: { shopId: TEST_SHOP_ID, customerCode: `TEST-POCKET2-${suffix}`, name: "Pocket Option 2 Test Customer", phonePrimary: "03001112222" },
  });
  customerId = customer.id;

  const sortBase = 9000 + Math.floor(Math.random() * 1000);
  pocketA = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "POCKET", code: `TEST_POCKET_A_${suffix}`, label: "Test Pocket A", sortOrder: sortBase, isActive: true },
  });
  pocketB = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "POCKET", code: `TEST_POCKET_B_${suffix}`, label: "Test Pocket B", sortOrder: sortBase + 1, isActive: true },
  });
  pocketC = await prisma.designOption.create({
    data: { shopId: TEST_SHOP_ID, category: "POCKET", code: `TEST_POCKET_C_${suffix}`, label: "Test Pocket C", sortOrder: sortBase + 2, isActive: true },
  });

  // ══════════════════════════════════════════════════════════════════
  // 1. validateOrderInput — order-level (position 1) pocket selection
  // ══════════════════════════════════════════════════════════════════
  console.log("1. validateOrderInput — order-level pocketOptionId/pocketOptionId2");

  const validTwoDistinct = await validateOrderInput(TEST_SHOP_ID, 
    buildFormData({ ...baseOrderFields(), pocketOptionId: pocketA.id, pocketOptionId2: pocketB.id })
  );
  check("2 distinct order-level pockets accepted", "data" in validTwoDistinct);
  if ("data" in validTwoDistinct) {
    check("data.pocketOptionId is pocketA", validTwoDistinct.data.pocketOptionId === pocketA.id);
    check("data.pocketOptionId2 is pocketB", validTwoDistinct.data.pocketOptionId2 === pocketB.id);
  }

  const validOnlyFirst = await validateOrderInput(TEST_SHOP_ID, buildFormData({ ...baseOrderFields(), pocketOptionId: pocketA.id }));
  check("only the first slot set (second omitted) is accepted, same as before this upgrade", "data" in validOnlyFirst);
  if ("data" in validOnlyFirst) {
    check("data.pocketOptionId2 is undefined when not submitted", validOnlyFirst.data.pocketOptionId2 === undefined);
  }

  const duplicateOrderLevel = await validateOrderInput(TEST_SHOP_ID, 
    buildFormData({ ...baseOrderFields(), pocketOptionId: pocketA.id, pocketOptionId2: pocketA.id })
  );
  check("the SAME option picked twice at order level is rejected", "error" in duplicateOrderLevel);
  if ("error" in duplicateOrderLevel) {
    check(
      "rejection message names the duplicate-pocket rule, not a generic one",
      duplicateOrderLevel.error === "The second Pocket Type selection must be different from the first."
    );
  }

  const invalidSecondId = await validateOrderInput(TEST_SHOP_ID, 
    buildFormData({ ...baseOrderFields(), pocketOptionId: pocketA.id, pocketOptionId2: "not-a-real-id" })
  );
  check("a nonexistent second pocket id is rejected (same validity check as the first slot)", "error" in invalidSecondId);

  // ══════════════════════════════════════════════════════════════════
  // 2. validateOrderInput — per-suit (position 2+) style-override pocket
  //    selection, same rule applied independently per suit.
  // ══════════════════════════════════════════════════════════════════
  console.log("2. validateOrderInput — per-suit (position 2) style-override pocketOptionId/pocketOptionId2");

  const itemLevelValid = await validateOrderInput(TEST_SHOP_ID, 
    buildFormData({
      ...baseOrderFields(),
      kameezQuantity: "2",
      pocketOptionId: pocketA.id,
      "item.2.suitType": "SIMPLE",
      "item.2.collarType": "FRENCH",
      "item.2.cuffType": "NOK_DAR",
      "item.2.gheraType": "SEEDHA",
      "item.2.pocketOptionId": pocketB.id,
      "item.2.pocketOptionId2": pocketC.id,
    })
  );
  check("suit 2's own override with 2 distinct pockets is accepted", "data" in itemLevelValid);
  if ("data" in itemLevelValid) {
    const suit2 = itemLevelValid.data.itemStyles[1];
    check("suit 2's style override carries pocketOptionId (pocketB)", suit2?.pocketOptionId === pocketB.id);
    check("suit 2's style override carries pocketOptionId2 (pocketC)", suit2?.pocketOptionId2 === pocketC.id);
    check("the ORDER's own pocket (pocketA) is untouched by suit 2's override", itemLevelValid.data.pocketOptionId === pocketA.id);
  }

  const itemLevelDuplicate = await validateOrderInput(TEST_SHOP_ID, 
    buildFormData({
      ...baseOrderFields(),
      kameezQuantity: "2",
      "item.2.suitType": "SIMPLE",
      "item.2.collarType": "FRENCH",
      "item.2.cuffType": "NOK_DAR",
      "item.2.gheraType": "SEEDHA",
      "item.2.pocketOptionId": pocketB.id,
      "item.2.pocketOptionId2": pocketB.id,
    })
  );
  check("suit 2 picking the SAME option twice is rejected", "error" in itemLevelDuplicate);
  if ("error" in itemLevelDuplicate) {
    check("the per-suit rejection is prefixed with which suit failed", itemLevelDuplicate.error.startsWith("Suit 2:"));
  }

  // ══════════════════════════════════════════════════════════════════
  // 3. order-build.ts — Prisma payload shape for create/update, order-
  //    level and per-item, including the explicit-disconnect-on-no-
  //    override/no-second-pick requirement (an UPDATE must clear what a
  //    CREATE can just omit).
  // ══════════════════════════════════════════════════════════════════
  console.log("3. order-build.ts — connect/disconnect payload shape for pocketOption2");

  const createPayload = buildOrderCreateData(TEST_SHOP_ID, customerId, "ORD-TEST-000001", "test-session-sub", validTwoDistinct.data);
  check(
    "buildOrderCreateData connects pocketOption2 when set",
    createPayload.pocketOption2 && createPayload.pocketOption2.connect?.id === pocketB.id
  );

  const createPayloadNoSecond = buildOrderCreateData(TEST_SHOP_ID, customerId, "ORD-TEST-000002", "test-session-sub", validOnlyFirst.data);
  check("buildOrderCreateData omits pocketOption2 (undefined) when not set, not a disconnect", createPayloadNoSecond.pocketOption2 === undefined);

  const updatePayload = buildOrderUpdateData(TEST_SHOP_ID, validTwoDistinct.data);
  check(
    "buildOrderUpdateData connects pocketOption2 when set",
    updatePayload.pocketOption2 && updatePayload.pocketOption2.connect?.id === pocketB.id
  );
  const updatePayloadNoSecond = buildOrderUpdateData(TEST_SHOP_ID, validOnlyFirst.data);
  check(
    "buildOrderUpdateData explicitly disconnects pocketOption2 when not set (never silently left stale)",
    updatePayloadNoSecond.pocketOption2?.disconnect === true
  );

  const newItemFields = newOrderItemFields(TEST_SHOP_ID, null, { suitType: "SIMPLE", collarType: "FRENCH", bainType: undefined, cuffType: null, gheraType: null, pocketOptionId: pocketB.id, pocketOptionId2: pocketC.id });
  check("newOrderItemFields connects pocketOption2 for a new suit's style override", newItemFields.pocketOption2?.connect?.id === pocketC.id);

  const updatedItemFieldsWithOverride = updatedOrderItemFields(TEST_SHOP_ID, null, { suitType: "SIMPLE", collarType: "FRENCH", bainType: undefined, cuffType: null, gheraType: null, pocketOptionId: pocketB.id, pocketOptionId2: pocketC.id });
  check("updatedOrderItemFields connects pocketOption2 when the override sets it", updatedItemFieldsWithOverride.pocketOption2?.connect?.id === pocketC.id);

  const updatedItemFieldsOverrideNoSecond = updatedOrderItemFields(TEST_SHOP_ID, null, { suitType: "SIMPLE", collarType: "FRENCH", bainType: undefined, cuffType: null, gheraType: null, pocketOptionId: pocketB.id, pocketOptionId2: undefined });
  check(
    "updatedOrderItemFields disconnects pocketOption2 when the override no longer sets a second pick",
    updatedItemFieldsOverrideNoSecond.pocketOption2?.disconnect === true
  );

  const updatedItemFieldsNoOverride = updatedOrderItemFields(TEST_SHOP_ID, null, null);
  check(
    "updatedOrderItemFields disconnects pocketOption2 when the style override is removed entirely",
    updatedItemFieldsNoOverride.pocketOption2?.disconnect === true
  );

  // ══════════════════════════════════════════════════════════════════
  // 4. Real end-to-end Prisma round-trip: create an order with 2 distinct
  //    pocket picks at both order level and a suit-2 style override,
  //    read it back, confirm both FKs persisted and resolve correctly.
  // ══════════════════════════════════════════════════════════════════
  console.log("4. Real Prisma round-trip — pocketOptionId2 persists on Order and OrderItem");

  const orderNumber = `ORD-POCKET2-${suffix}`;
  const created = await prisma.order.create({
    data: {
      shopId: TEST_SHOP_ID,
      orderNumber,
      customerId,
      orderDate: new Date(),
      deliveryDate: new Date(Date.now() + 7 * 86400000),
      measurementMode: "KAMEEZ_SHALWAR",
      collarType: "POINT",
      pocketOptionId: pocketA.id,
      pocketOptionId2: pocketB.id,
      totalAmount: "1000.00",
      advanceAmount: "0.00",
      balanceAmount: "1000.00",
      status: "PENDING",
      items: {
        create: [
          { shopId: TEST_SHOP_ID, position: 1 },
          { shopId: TEST_SHOP_ID, position: 2,
            suitType: "SIMPLE",
            collarType: "FRENCH",
            pocketOptionId: pocketB.id,
            pocketOptionId2: pocketC.id,
          },
        ],
      },
    },
    include: { pocketOption: true, pocketOption2: true, items: { include: { pocketOption: true, pocketOption2: true } } },
  });
  orderIds.push(created.id);

  check("order.pocketOptionId2 persisted", created.pocketOptionId2 === pocketB.id);
  check("order.pocketOption2 resolves to pocketB", created.pocketOption2?.id === pocketB.id);
  const item2 = created.items.find((i) => i.position === 2);
  check("item 2's pocketOptionId2 persisted", item2?.pocketOptionId2 === pocketC.id);
  check("item 2's pocketOption2 resolves to pocketC", item2?.pocketOption2?.id === pocketC.id);

  // ══════════════════════════════════════════════════════════════════
  // 5. combinedPocketLabel — the shared text joiner Online's own order
  //    detail page and Offline's order-detail-view both call.
  // ══════════════════════════════════════════════════════════════════
  console.log("5. combinedPocketLabel");
  check("both set -> comma-joined", combinedPocketLabel({ label: "Test Pocket A" }, { label: "Test Pocket B" }) === "Test Pocket A, Test Pocket B");
  check("only the first set -> just that label", combinedPocketLabel({ label: "Test Pocket A" }, null) === "Test Pocket A");
  check("only the second set -> just that label", combinedPocketLabel(null, { label: "Test Pocket B" }) === "Test Pocket B");
  check("neither set -> em dash placeholder", combinedPocketLabel(null, null) === "—");

  // ══════════════════════════════════════════════════════════════════
  // 6. Offline order-edit-resolution.ts — resolveOrderEditSuitsLocally's
  //    pocketOption2 inherit-vs-override resolution, same rule the
  //    (already-existing) pocketOption resolution follows.
  // ══════════════════════════════════════════════════════════════════
  console.log("6. offline order-edit-resolution.ts — pocketOption2 inherit vs. per-suit override");

  const localOrder = {
    id: "local-order-1",
    customerId,
    orderNumber: null,
    orderDate: new Date().toISOString(),
    deliveryDate: null,
    measurementMode: "KAMEEZ_SHALWAR",
    suitType: null,
    collarType: "POINT",
    bainType: null,
    cuffType: null,
    gheraType: null,
    pattiOptionId: null,
    panchaOptionId: null,
    defaultMeasurementSnapshotId: null,
    totalAmount: "1000.00",
    advanceAmount: "0.00",
    balanceAmount: "1000.00",
    princeCoatUnitPrice: null,
    waistcoatUnitPrice: null,
    status: "PENDING",
    note: null,
    createdById: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    baseUpdatedAt: new Date().toISOString(),
    syncStatus: "synced",
  };
  const localDetail = {
    order: localOrder,
    customer: null,
    pocketOption: { id: pocketA.id, category: "POCKET", code: "A", label: "Test Pocket A", sortOrder: 1, isActive: true },
    pocketOption2: { id: pocketB.id, category: "POCKET", code: "B", label: "Test Pocket B", sortOrder: 2, isActive: true },
    pattiOption: null,
    panchaOption: null,
    defaultMeasurementSnapshot: null,
    items: [
      {
        id: "item-1",
        orderId: "local-order-1",
        position: 1,
        measurementSnapshotId: null,
        suitType: null,
        collarType: null,
        bainType: null,
        cuffType: null,
        gheraType: null,
        pocketOptionId: null,
        pocketOptionId2: null,
        measurementMode: null,
        coatGarmentSelection: null,
        createdAt: localOrder.createdAt,
        updatedAt: localOrder.updatedAt,
        syncStatus: "synced",
        measurementSnapshot: null,
        pocketOption: null,
        pocketOption2: null,
      },
      {
        id: "item-2",
        orderId: "local-order-1",
        position: 2,
        measurementSnapshotId: null,
        suitType: "SIMPLE",
        collarType: "FRENCH",
        bainType: null,
        cuffType: null,
        gheraType: null,
        pocketOptionId: pocketB.id,
        pocketOptionId2: pocketC.id,
        measurementMode: null,
        coatGarmentSelection: null,
        createdAt: localOrder.createdAt,
        updatedAt: localOrder.updatedAt,
        syncStatus: "synced",
        measurementSnapshot: null,
        pocketOption: { id: pocketB.id, category: "POCKET", code: "B", label: "Test Pocket B", sortOrder: 2, isActive: true },
        pocketOption2: { id: pocketC.id, category: "POCKET", code: "C", label: "Test Pocket C", sortOrder: 3, isActive: true },
      },
    ],
  };
  const suits = resolveOrderEditSuitsLocally(localDetail);
  const suit1 = suits.find((s) => s.position === 1);
  const suit2 = suits.find((s) => s.position === 2);
  check("suit 1 (no override) inherits the ORDER's pocketOption2 (pocketB)", suit1?.style.pocketOption2?.id === pocketB.id);
  check("suit 2 (has its own style override) uses its OWN pocketOption2 (pocketC)", suit2?.style.pocketOption2?.id === pocketC.id);

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
} catch (err) {
  console.error("Unexpected error:", err);
  failures++;
} finally {
  // Cleanup — best-effort, in dependency order.
  for (const orderId of orderIds) {
    await prisma.orderItem.deleteMany({ where: { orderId } }).catch(() => {});
    await prisma.order.delete({ where: { id: orderId } }).catch(() => {});
  }
  if (pocketA) await prisma.designOption.delete({ where: { id: pocketA.id } }).catch(() => {});
  if (pocketB) await prisma.designOption.delete({ where: { id: pocketB.id } }).catch(() => {});
  if (pocketC) await prisma.designOption.delete({ where: { id: pocketC.id } }).catch(() => {});
  if (customerId) await prisma.customer.delete({ where: { id: customerId } }).catch(() => {});
  await prisma.$disconnect();
}

process.exit(failures === 0 ? 0 : 1);
