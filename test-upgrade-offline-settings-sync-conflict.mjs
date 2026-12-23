// Regression test for applyShopSettingsUpdateSync
// (src/lib/shop-settings-sync.ts) — the server-side half of the new
// UPDATE_SHOP_SETTINGS offline sync op. ShopSettings is a true singleton
// (`singleton: true`, no tenant column on this branch), so the guard is
// an atomic conditional `updateMany({ where: { singleton: true,
// updatedAt: baseUpdatedAt } })` instead of an id lookup — this test
// confirms that still behaves exactly like the existing
// applyCustomerUpdateSync conflict guard (same "stale baseline + real
// content change -> 409 conflict", "stale baseline + identical content
// already applied -> idempotent success", "two concurrent identical
// updates both succeed, neither is a false conflict" contract), same
// approach as test-upgrade-sync-concurrency-customer-status-delete.mjs.
//
// Runs against the real sui_dhaga_test database (never the real
// development database — assertTestDatabase() aborts otherwise). The
// singleton ShopSettings row is saved before this test touches it and
// restored in the `finally` block, since unlike a disposable test
// customer/order there is only ever one such row for the whole test
// database and other tests may depend on its prior state.
//
// Run ONLY via: npx tsx test-upgrade-offline-settings-sync-conflict.mjs
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT_ROOT = path.dirname(fileURLToPath(import.meta.url));
process.loadEnvFile(path.join(PROJECT_ROOT, ".env.test"));

const { assertTestDatabase } = await import("./scripts/lib/test-db-guard.mjs");
assertTestDatabase(process.env.DATABASE_URL);

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

// Multi-tenancy — every fixture below belongs to the test
// database's one shop. Resolved once here rather than repeated at
// each create; see scripts/lib/test-shop.mjs.
const { getTestShopId } = await import("./scripts/lib/test-shop.mjs");
const TEST_SHOP_ID = await getTestShopId(prisma);

const shopSettingsSyncModule = await import("./src/lib/shop-settings-sync.ts");
const { applyShopSettingsUpdateSync } = shopSettingsSyncModule.default ?? shopSettingsSyncModule;

let failures = 0;
function check(label, condition) {
  if (condition) {
    console.log(`  PASS: ${label}`);
  } else {
    console.error(`  FAIL: ${label}`);
    failures++;
  }
}

function fields(overrides) {
  return {
    name: "Conflict Test Shop",
    phone: "03001112222",
    address: "",
    tagline: "",
    defaultAdvancePercent: "",
    prices: {},
    ...overrides,
  };
}

/**
 * Normalizes a ShopSettings row for comparison/logging:
 * `defaultAdvancePercent` is a Prisma Decimal (never comparable with
 * ===), and `defaultPrices` comes back from Postgres jsonb with its keys
 * canonicalized by length-then-alphabetically rather than in the order
 * they were written — so sorting the keys is the only comparison that
 * means "the same content".
 */
function serializeSettings(row) {
  if (!row) return null;
  const prices = row.defaultPrices && typeof row.defaultPrices === "object" ? row.defaultPrices : {};
  return {
    name: row.name,
    phone: row.phone,
    address: row.address,
    tagline: row.tagline,
    defaultAdvancePercent: row.defaultAdvancePercent === null ? null : String(row.defaultAdvancePercent),
    defaultPrices: Object.fromEntries(Object.keys(prices).sort().map((key) => [key, String(prices[key])])),
  };
}

/**
 * Writes the captured original values back, then READS THE ROW BACK and
 * compares every field, throwing if anything differs. Verifying matters
 * as much as writing: a restore can fail without throwing (a partial
 * write, a silently coerced Decimal, a dropped jsonb key), and a
 * cleanup that "succeeded" while leaving the shared singleton wrong is
 * exactly the failure mode this test is being hardened against.
 */
async function restoreAndVerifyOriginalSettings() {
  await prisma.shopSettings.update({
    where: { shopId: TEST_SHOP_ID },
    data: {
      name: originalSettings.name,
      phone: originalSettings.phone,
      address: originalSettings.address,
      tagline: originalSettings.tagline,
      defaultAdvancePercent: originalSettings.defaultAdvancePercent,
      defaultPrices: originalSettings.defaultPrices,
    },
  });

  const readBack = await prisma.shopSettings.findUnique({ where: { shopId: TEST_SHOP_ID } });
  const expected = JSON.stringify(serializeSettings(originalSettings));
  const actual = JSON.stringify(serializeSettings(readBack));
  if (actual !== expected) {
    throw new Error(`the row read back after restoring does not match the captured original.\n        Read back: ${actual}\n        Captured:  ${expected}`);
  }
}

let originalSettings = null;
// Distinguishes "the capture read completed and found no row" from "the
// capture read never completed at all". Without this the `finally`
// block cannot tell those apart, and a transient error on the capture
// read alone would send cleanup down the deleteMany() path and DESTROY
// the shared singleton row this test was only supposed to borrow.
let settingsCaptured = false;

try {
  originalSettings = await prisma.shopSettings.findUnique({ where: { shopId: TEST_SHOP_ID } });
  settingsCaptured = true;

  // Start from a known baseline row so every assertion below is against
  // a value this test itself just wrote, not whatever was there before.
  // Seeded directly via Prisma's own column shapes (defaultAdvancePercent
  // as a nullable Decimal, defaultPrices as the JSON bag) — distinct from
  // fields()'s ShopSettingsFields shape (raw strings), which is only what
  // applyShopSettingsUpdateSync itself accepts.
  const seedData = { name: "Seed Shop", phone: "03001112222", address: null, tagline: null, defaultAdvancePercent: null, defaultPrices: {} };
  const seeded = await prisma.shopSettings.upsert({
    where: { shopId: TEST_SHOP_ID },
    create: { shopId: TEST_SHOP_ID, ...seedData },
    update: seedData,
  });

  // ══════════════════════════════════════════════════════════════════
  // 1. Stale baseline + genuinely different content -> real conflict
  // ══════════════════════════════════════════════════════════════════
  console.log("1a. First legit edit succeeds");
  const baseline1 = seeded.updatedAt.toISOString();
  const r1a = await applyShopSettingsUpdateSync(TEST_SHOP_ID, { ...fields({ name: "First Legit Edit" }), baseUpdatedAt: baseline1 });
  check("first edit succeeds", r1a.ok === true);

  const afterR1a = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId: TEST_SHOP_ID } });
  check("the name was actually updated", afterR1a.name === "First Legit Edit");

  console.log("1b. Stale baseline + different content -> real conflict");
  const r1b = await applyShopSettingsUpdateSync(TEST_SHOP_ID, {
    ...fields({ name: "Second Edit, Stale Baseline, Different Content" }),
    baseUpdatedAt: baseline1, // deliberately stale — same as before the first edit
  });
  check("stale baseline + different content is a real conflict", !r1b.ok && r1b.reason === "conflict");
  check(
    "the conflict reports the ACTUAL current updatedAt",
    !r1b.ok && r1b.reason === "conflict" && r1b.serverUpdatedAt === afterR1a.updatedAt.toISOString()
  );
  const afterR1b = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId: TEST_SHOP_ID } });
  check("the rejected conflicting edit did NOT overwrite the stored name", afterR1b.name === "First Legit Edit");

  // ══════════════════════════════════════════════════════════════════
  // 2. Stale baseline + IDENTICAL content already applied -> idempotent
  //    success, not a conflict (a retried/duplicate sync attempt)
  // ══════════════════════════════════════════════════════════════════
  console.log("2. Stale baseline + identical content already applied -> idempotent success");
  const r2 = await applyShopSettingsUpdateSync(TEST_SHOP_ID, {
    ...fields({ name: "First Legit Edit" }), // identical to what's already stored
    baseUpdatedAt: baseline1, // still stale
  });
  check("identical content under a stale baseline is idempotent success", r2.ok === true);

  // ══════════════════════════════════════════════════════════════════
  // 3. Two concurrent identical updates — one applies, the other
  //    replays idempotently; neither reports a false conflict
  // ══════════════════════════════════════════════════════════════════
  console.log("3. Two concurrent identical updates both succeed");
  const beforeR3 = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId: TEST_SHOP_ID } });
  const [r3a, r3b] = await Promise.all([
    applyShopSettingsUpdateSync(TEST_SHOP_ID, { ...fields({ name: "Concurrent Edit" }), baseUpdatedAt: beforeR3.updatedAt.toISOString() }),
    applyShopSettingsUpdateSync(TEST_SHOP_ID, { ...fields({ name: "Concurrent Edit" }), baseUpdatedAt: beforeR3.updatedAt.toISOString() }),
  ]);
  check("both concurrent identical requests report success", r3a.ok === true && r3b.ok === true);

  // ══════════════════════════════════════════════════════════════════
  // 4. Invalid input is rejected server-side too (never trusts the
  //    client's own local parse — re-validates independently)
  // ══════════════════════════════════════════════════════════════════
  console.log("4. Invalid input is rejected server-side, independent of any client-side check");
  const beforeR4 = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId: TEST_SHOP_ID } });
  const r4 = await applyShopSettingsUpdateSync(TEST_SHOP_ID, {
    ...fields({ name: "Should Not Apply", defaultAdvancePercent: "999" }),
    baseUpdatedAt: beforeR4.updatedAt.toISOString(),
  });
  check("rejected as invalid-input", !r4.ok && r4.reason === "invalid-input");
  const afterR4 = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId: TEST_SHOP_ID } });
  check("the invalid edit did not change the stored name", afterR4.name === beforeR4.name);
} catch (err) {
  console.error("Unexpected error during test:", err);
  failures++;
} finally {
  // Restore the singleton row to whatever it was before this test ran,
  // since other tests — and the app reading this database — depend on
  // its prior state.
  //
  // Cleanup here is NEVER allowed to fail silently. A swallowed
  // `.catch(() => {})` would leave the shared sui_dhaga_test singleton
  // holding this test's own "Concurrent Edit"/"Seed Shop" values while
  // the test still printed "All checks passed", so every later test and
  // the app itself would read polluted settings with nothing in any log
  // saying why. `failures` is read after this block, so incrementing it
  // here makes the process exit non-zero: a restoration failure fails
  // the test as visibly as a failed assertion.
  try {
    if (!settingsCaptured) {
      // The capture read never completed, so there is nothing
      // trustworthy to restore. Deleting or writing a guessed value
      // would be strictly worse than leaving the row alone and saying so.
      throw new Error(
        "the original settings were never captured (the capture read itself failed), so this test cannot restore them. " +
          "The row has been left untouched rather than deleted or overwritten with a guess."
      );
    }
    if (!originalSettings) {
      // Genuinely no row existed beforehand — this test's own seed
      // upsert created it, so removing it is the correct restore.
      await prisma.shopSettings.deleteMany({ where: { shopId: TEST_SHOP_ID } });
      const readBack = await prisma.shopSettings.findUnique({ where: { shopId: TEST_SHOP_ID } });
      if (readBack) {
        throw new Error("the singleton row created by this test's seed still exists after attempting to delete it.");
      }
    } else {
      await restoreAndVerifyOriginalSettings();
    }
  } catch (restoreError) {
    failures++;
    console.error("\n  FAIL: CLEANUP — the original ShopSettings singleton was not restored.");
    console.error(`        Reason: ${restoreError?.message ?? restoreError}`);
    console.error(`        Captured original: ${JSON.stringify(serializeSettings(originalSettings))}`);
    if (restoreError?.stack) {
      console.error(restoreError.stack);
    }
  }
  await prisma.$disconnect();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
} else {
  console.log("\nAll checks passed.");
  process.exit(0);
}
