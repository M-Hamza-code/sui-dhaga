// Phase 4 (offline parity fix) — offline-sync business logic for
// UPDATE_SHOP_SETTINGS, same shape as customer-sync.ts's
// applyCustomerUpdateSync: a simple, safe version guard (last-write-wins
// WITH a check, never a blind overwrite), shared by nothing else yet
// (updateShopSettings, the existing Server Action, stays separate and
// unmodified — only its validation is now shared, via
// shop-settings-validation.ts).
//
// ShopSettings has no per-record id the client knows, the way
// Customer/Order do — there is exactly one row per shop — so the
// conditional update is keyed by `shopId` + `updatedAt` instead of `id`
// + `updatedAt`. (It was keyed by a `singleton: true` flag before
// multi-tenancy; same guarantee, now scoped to one tenant.)
import { prisma } from "@/lib/prisma";
import { parseShopSettingsInput, type ShopSettingsFields } from "@/lib/shop-settings-validation";

// Postgres jsonb does NOT preserve the original key insertion order —
// it canonicalizes object keys by length then alphabetically on
// storage. A freshly-parsed in-memory defaultPrices object (insertion
// order: SUIT_TYPE_OPTIONS order, then PRINCE_COAT/WAISTCOAT) can
// therefore come back from the DB with its keys in a different order,
// making a naive JSON.stringify comparison spuriously report "changed"
// for two objects with identical key/value pairs. Sorting keys before
// stringifying makes the comparison order-independent, matching what
// "the exact same content" actually means here.
function sortedPricesJson(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return JSON.stringify(value ?? null);
  }
  const obj = value as Record<string, unknown>;
  const sorted = Object.fromEntries(Object.keys(obj).sort().map((key) => [key, obj[key]]));
  return JSON.stringify(sorted);
}

export type ShopSettingsUpdateSyncResult =
  | { ok: true; updatedAt: string }
  | { ok: false; reason: "conflict"; serverUpdatedAt: string }
  | { ok: false; reason: "invalid-input"; message: string };

export async function applyShopSettingsUpdateSync(
  shopId: string,
  input: ShopSettingsFields & { baseUpdatedAt: string }
): Promise<ShopSettingsUpdateSyncResult> {
  const parsed = parseShopSettingsInput(input);
  if (!parsed.ok) {
    return { ok: false, reason: "invalid-input", message: parsed.error };
  }
  const values = parsed.data;

  const existing = await prisma.shopSettings.findUnique({ where: { shopId } });

  // A brand-new install with no ShopSettings row at all — created here
  // rather than treated as "not found", matching updateShopSettings's
  // own upsert (Step 9 architecture: the row is lazily created on first
  // write, not provisioned ahead of time). No conflict is possible
  // against a row that doesn't exist yet.
  if (!existing) {
    const created = await prisma.shopSettings.create({ data: { shopId, ...values } });
    return { ok: true, updatedAt: created.updatedAt.toISOString() };
  }

  const alreadyMatches =
    existing.name === values.name &&
    existing.phone === values.phone &&
    existing.address === values.address &&
    existing.tagline === values.tagline &&
    (existing.defaultAdvancePercent?.toString() ?? null) === values.defaultAdvancePercent &&
    sortedPricesJson(existing.defaultPrices) === sortedPricesJson(values.defaultPrices);

  if (alreadyMatches) {
    // Nothing actually changed, regardless of baseline — a safe no-op,
    // not worth a write, and not a conflict even if the baseline is
    // stale (the desired end state already holds). Same rule
    // applyCustomerUpdateSync already uses.
    return { ok: true, updatedAt: existing.updatedAt.toISOString() };
  }

  // Atomic conditional update — one statement, not a separate
  // read-then-write, so there is no TOCTOU gap between checking the
  // version and applying it.
  const conditional = await prisma.shopSettings.updateMany({
    where: { shopId, updatedAt: new Date(input.baseUpdatedAt) },
    data: values,
  });

  if (conditional.count !== 1) {
    const current = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId } });
    const stillMatches =
      current.name === values.name &&
      current.phone === values.phone &&
      current.address === values.address &&
      current.tagline === values.tagline &&
      (current.defaultAdvancePercent?.toString() ?? null) === values.defaultAdvancePercent &&
      sortedPricesJson(current.defaultPrices) === sortedPricesJson(values.defaultPrices);
    if (stillMatches) {
      // A concurrent request already applied this exact change (or this
      // is our own retry racing itself) — idempotent success, not a
      // conflict.
      return { ok: true, updatedAt: current.updatedAt.toISOString() };
    }
    return { ok: false, reason: "conflict", serverUpdatedAt: current.updatedAt.toISOString() };
  }

  const updated = await prisma.shopSettings.findUniqueOrThrow({ where: { shopId } });
  return { ok: true, updatedAt: updated.updatedAt.toISOString() };
}
