// Regression test for the offline-completion task's Settings item:
// enqueueUpdateShopSettings (src/lib/offline/sync-engine.ts) is the new
// local-first entry point for editing the ShopSettings singleton while
// offline, mirroring enqueueUpdateCustomer's existing baseUpdatedAt-
// guard pattern.
//
// What this test actually exercises:
//   - A valid edit is written to Dexie (syncStatus: "pending") and a
//     matching UPDATE_SHOP_SETTINGS item is queued.
//   - The queued item's payload carries the RAW input fields (name,
//     phone, address, tagline, defaultAdvancePercent, prices — all
//     unparsed strings), NOT the locally-parsed/fallback-applied
//     values — so the server (applyShopSettingsUpdateSync,
//     shop-settings-sync.ts) re-validates independently instead of
//     trusting the client's own parse, exactly like UPDATE_CUSTOMER's
//     payload is never the client's parsed result either.
//   - Malformed money/percent input is rejected before any local Dexie
//     write happens at all (same "validate first, write never" contract
//     as enqueueCreateOrder's advance-amount check).
//   - baseUpdatedAt is captured from the current local row (or null for
//     a brand-new, never-synced-yet row) at enqueue time.
//
// Server-side conflict detection (stale baseUpdatedAt -> 409, same-
// content idempotent retry) is NOT exercised here — that lives in
// applyShopSettingsUpdateSync and needs a real database; see
// test-upgrade-offline-settings-sync-conflict.mjs for that half.
//
// Imports the REAL production module directly via `tsx` — not a
// hand-copy. Uses fake-indexeddb (already a devDependency) so Dexie has
// a real IndexedDB to run against under Node.
//
// Run via: npx tsx test-upgrade-offline-settings-update.mjs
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
const { enqueueUpdateShopSettings } = syncEngine;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

function buildInput(overrides) {
  return {
    name: "Sui Dhaga Tailors",
    phone: "03001234567",
    address: "Shop 4, Main Market",
    tagline: "Stitched to perfection",
    defaultAdvancePercent: "50",
    prices: { SIMPLE: "2000", DESIGNING: "3000", PRINCE_COAT: "5000", WAISTCOAT: "3000" },
    ...overrides,
  };
}

try {
  const db = getOfflineDb();
  await db.open();

  // ══════════════════════════════════════════════════════════════════
  // 1. Valid edit on a brand-new, never-synced row
  // ══════════════════════════════════════════════════════════════════
  console.log("1. enqueueUpdateShopSettings: valid edit on a fresh row");
  const queueCountBefore = (await db.syncQueue.toArray()).length;
  const result1 = await enqueueUpdateShopSettings(buildInput());
  check("queued successfully", result1.queued === true);

  const rows1 = await db.shopSettings.toArray();
  check("exactly one local shopSettings row exists", rows1.length === 1);
  check("the local row's name reflects the edit", rows1[0].name === "Sui Dhaga Tailors");
  check("the local row is marked pending sync", rows1[0].syncStatus === "pending");
  check("baseUpdatedAt is null for a never-synced-before row", rows1[0].baseUpdatedAt === null);

  const queueItems1 = await db.syncQueue.toArray();
  check("exactly one new sync queue item was added", queueItems1.length === queueCountBefore + 1);
  const queuedItem1 = queueItems1[queueItems1.length - 1];
  check("queued op is UPDATE_SHOP_SETTINGS", queuedItem1.op === "UPDATE_SHOP_SETTINGS");

  // ══════════════════════════════════════════════════════════════════
  // 2. The queued payload carries RAW fields, not the parsed result —
  //    the actual design fix this test exists to lock in.
  // ══════════════════════════════════════════════════════════════════
  console.log("2. Queued payload carries raw (unparsed) fields, not pre-parsed defaultPrices");
  check("payload.name is the raw input value", queuedItem1.payload.name === "Sui Dhaga Tailors");
  check("payload.defaultAdvancePercent is the raw string '50'", queuedItem1.payload.defaultAdvancePercent === "50");
  check(
    "payload.prices is the raw per-suit-type map keyed exactly as submitted (not a 'defaultPrices' field)",
    queuedItem1.payload.prices && queuedItem1.payload.prices.SIMPLE === "2000" && queuedItem1.payload.prices.PRINCE_COAT === "5000"
  );
  check("payload has no leftover 'defaultPrices' key from the old (incorrect) shape", queuedItem1.payload.defaultPrices === undefined);
  check("payload carries baseUpdatedAt for the server-side conflict guard", "baseUpdatedAt" in queuedItem1.payload);

  // ══════════════════════════════════════════════════════════════════
  // 3. A second edit captures the PREVIOUS local row's baseUpdatedAt
  // ══════════════════════════════════════════════════════════════════
  console.log("3. A second edit on an already-queued row carries forward a real baseUpdatedAt");
  await db.shopSettings.toCollection().modify({ baseUpdatedAt: "2026-01-01T00:00:00.000Z", syncStatus: "synced" });
  const result2 = await enqueueUpdateShopSettings(buildInput({ name: "Sui Dhaga Tailors (Renamed)" }));
  check("queued successfully", result2.queued === true);
  const queueItems2 = await db.syncQueue.toArray();
  const queuedItem2 = queueItems2[queueItems2.length - 1];
  check("baseUpdatedAt carried forward from the existing local row", queuedItem2.payload.baseUpdatedAt === "2026-01-01T00:00:00.000Z");
  check("payload.name reflects the new edit", queuedItem2.payload.name === "Sui Dhaga Tailors (Renamed)");

  // ══════════════════════════════════════════════════════════════════
  // 4. Malformed input is rejected before any local write
  // ══════════════════════════════════════════════════════════════════
  console.log("4. Malformed input is rejected before any local write");

  console.log("  4a. Invalid advance percentage (> 100)");
  const rowCountBefore4a = (await db.shopSettings.toArray()).length;
  const queueCountBefore4a = (await db.syncQueue.toArray()).length;
  const badPercent = await enqueueUpdateShopSettings(buildInput({ defaultAdvancePercent: "150" }));
  check("rejected with queued:false", badPercent.queued === false);
  check("reason is invalid-input", badPercent.reason === "invalid-input");
  check("message matches the shared validator's own wording", badPercent.message === "Default Advance Percentage must be between 0 and 100");
  check("no new local shopSettings row was written", (await db.shopSettings.toArray()).length === rowCountBefore4a);
  check("no new sync queue item was added", (await db.syncQueue.toArray()).length === queueCountBefore4a);

  console.log("  4b. Malformed suit price");
  const badPrice = await enqueueUpdateShopSettings(buildInput({ prices: { ...buildInput().prices, SIMPLE: "not-a-number" } }));
  check("rejected with queued:false", badPrice.queued === false);
  check("reason is invalid-input", badPrice.reason === "invalid-input");
  check("no new local shopSettings row was written", (await db.shopSettings.toArray()).length === rowCountBefore4a);
  check("no new sync queue item was added", (await db.syncQueue.toArray()).length === queueCountBefore4a);

  console.log("  4c. Missing shop name");
  const badName = await enqueueUpdateShopSettings(buildInput({ name: "" }));
  check("rejected with queued:false", badName.queued === false);
  check("reason is invalid-input", badName.reason === "invalid-input");
  check("message matches the shared validator's own wording", badName.message === "Shop Name is required");
  check("no new local shopSettings row was written", (await db.shopSettings.toArray()).length === rowCountBefore4a);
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
