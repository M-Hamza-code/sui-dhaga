// Phase 4 (offline parity fix) — Settings validation, extracted out of
// shop-settings-actions.ts's updateShopSettings() so the new offline
// sync path (enqueueUpdateShopSettings in sync-engine.ts, and its
// matching /api/sync/shop-settings-update Route Handler) can share the
// exact same rule instead of a second, drifting definition — the same
// "Step 56" extraction precedent customer-validation.ts and
// order-actions.ts's validateOrderInput already established for their
// own online/offline pairs. updateShopSettings's own observable
// behavior is unchanged: same three validation stages, same order
// (name/phone/address/tagline -> advance percent -> prices), same
// first-error-wins short-circuit, same error text.
//
// Deliberately NOT "use server" and imports nothing server-only (no
// Prisma, no auth) — sync-engine.ts (bundled into client JS) needs to
// call this too, the same boundary customer-validation.ts already
// crosses for enqueueCreateCustomer/enqueueUpdateCustomer.
import { z } from "zod";
import { MONEY_REGEX } from "@/lib/money";
import { PHONE_REGEX } from "@/lib/phone";
import { SUIT_TYPE_OPTIONS } from "@/lib/order-options";
import { DEFAULT_GARMENT_PRICE_FALLBACK } from "@/lib/shop-settings";

export const settingsInputSchema = z.object({
  name: z.string().trim().min(1, "Shop Name is required").max(120, "Shop Name is too long"),
  phone: z.string().trim().refine((v) => v === "" || PHONE_REGEX.test(v), "Enter a valid phone number"),
  address: z.string().trim().max(500, "Address is too long").optional(),
  tagline: z.string().trim().max(200, "Tagline is too long").optional(),
});

const PERCENT_REGEX = /^\d{1,3}(\.\d{1,2})?$/;

/** "" -> no default (null). Otherwise must be a valid 0-100 percentage, matching Decimal(5,2). */
export function parseAdvancePercent(raw: string): { value: string | null; error?: string } {
  const trimmed = raw.trim();
  if (trimmed === "") return { value: null };
  if (!PERCENT_REGEX.test(trimmed)) {
    return { value: null, error: "Default Advance Percentage must be a valid number (e.g. 50 or 33.33)" };
  }
  const n = Number(trimmed);
  if (n < 0 || n > 100) {
    return { value: null, error: "Default Advance Percentage must be between 0 and 100" };
  }
  return { value: trimmed };
}

export interface ShopSettingsFields {
  name: string;
  phone: string;
  address: string;
  tagline: string;
  defaultAdvancePercent: string;
  /** Raw strings keyed by each SUIT_TYPE_OPTIONS value plus "PRINCE_COAT"/"WAISTCOAT" — the same price.<key> fields updateShopSettings already reads from FormData, pre-extracted by the caller. */
  prices: Record<string, string>;
}

export interface ParsedShopSettings {
  name: string;
  phone: string;
  address: string | null;
  tagline: string | null;
  defaultAdvancePercent: string | null;
  defaultPrices: Record<string, string>;
}

export function parseShopSettingsInput(
  fields: ShopSettingsFields
): { ok: true; data: ParsedShopSettings } | { ok: false; error: string } {
  const parsed = settingsInputSchema.safeParse({
    name: fields.name || "",
    phone: fields.phone || "",
    address: fields.address || undefined,
    tagline: fields.tagline || undefined,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((issue) => issue.message).join(" ") };
  }
  const data = parsed.data;

  const percentResult = parseAdvancePercent(fields.defaultAdvancePercent ?? "");
  if (percentResult.error) {
    return { ok: false, error: percentResult.error };
  }

  const defaultPrices: Record<string, string> = {};
  const priceErrors: string[] = [];
  for (const option of SUIT_TYPE_OPTIONS) {
    const raw = fields.prices[option.value];
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed === "") continue;
    if (!MONEY_REGEX.test(trimmed)) {
      priceErrors.push(`${option.label} price must be a valid non-negative number`);
      continue;
    }
    defaultPrices[option.value] = trimmed;
  }

  const GARMENT_PRICE_LABELS: Record<keyof typeof DEFAULT_GARMENT_PRICE_FALLBACK, string> = {
    PRINCE_COAT: "Prince Coat",
    WAISTCOAT: "Waistcoat",
  };
  for (const key of Object.keys(DEFAULT_GARMENT_PRICE_FALLBACK) as (keyof typeof DEFAULT_GARMENT_PRICE_FALLBACK)[]) {
    const raw = fields.prices[key];
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    if (trimmed === "") {
      defaultPrices[key] = DEFAULT_GARMENT_PRICE_FALLBACK[key];
      continue;
    }
    if (!MONEY_REGEX.test(trimmed)) {
      priceErrors.push(`${GARMENT_PRICE_LABELS[key]} price must be a valid non-negative number`);
      continue;
    }
    defaultPrices[key] = trimmed;
  }
  if (priceErrors.length > 0) {
    return { ok: false, error: priceErrors.join(" ") };
  }

  return {
    ok: true,
    data: {
      name: data.name,
      phone: data.phone,
      address: data.address || null,
      tagline: data.tagline || null,
      defaultAdvancePercent: percentResult.value,
      defaultPrices,
    },
  };
}
