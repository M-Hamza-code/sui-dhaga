"use server";

// Server Action for the Settings screen (Step 18). ShopSettings has been a
// real singleton row since Step 9; this is its first reader/writer form.
// Follows the same shape every other mutating action in this app already
// uses: requireSession() first, Zod-validate, redirect with ?error= on
// failure, upsert, revalidate, redirect on success.
//
// Phase 4 (offline parity fix) — the actual validation (name/phone/
// address/tagline, advance percent, per-suit-type prices) moved to
// shop-settings-validation.ts so the new offline sync path
// (enqueueUpdateShopSettings + /api/sync/shop-settings-update) shares
// the exact same rule rather than a second, drifting copy. Nothing
// about this function's own observable behavior changed: same fields
// read from the same FormData keys, same three-stage order, same
// first-error-wins redirect, same error text.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";
import { requireShopId } from "@/lib/tenancy/shop-context";
import { SUIT_TYPE_OPTIONS } from "@/lib/order-options";
import { DEFAULT_GARMENT_PRICE_FALLBACK } from "@/lib/shop-settings";
import { parseShopSettingsInput } from "@/lib/shop-settings-validation";

export async function updateShopSettings(formData: FormData): Promise<void> {
  await requireSession();
  const shopId = await requireShopId();

  const prices: Record<string, string> = {};
  for (const option of SUIT_TYPE_OPTIONS) {
    prices[option.value] = String(formData.get(`price.${option.value}`) ?? "");
  }
  for (const key of Object.keys(DEFAULT_GARMENT_PRICE_FALLBACK)) {
    prices[key] = String(formData.get(`price.${key}`) ?? "");
  }

  const result = parseShopSettingsInput({
    name: String(formData.get("name") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    address: String(formData.get("address") ?? ""),
    tagline: String(formData.get("tagline") ?? ""),
    defaultAdvancePercent: String(formData.get("defaultAdvancePercent") ?? ""),
    prices,
  });

  if (!result.ok) {
    redirect(`/settings?error=${encodeURIComponent(result.error)}`);
  }

  const values = result.data;

  // One settings row per shop, keyed by the unique `shopId`. This was
  // keyed by a `singleton: true` flag while the product was one shop;
  // the guarantee is the same, just scoped — the unique index makes a
  // second row for the same shop impossible at the database level even
  // if this ever raced. Updates the existing row, and creates one only
  // for a shop that has never saved its settings.
  await prisma.shopSettings.upsert({
    where: { shopId },
    update: values,
    create: { shopId, ...values },
  });

  // The print/WhatsApp preview pages read ShopSettings fresh from Prisma
  // on every request already (they're fully dynamic — requireSession/
  // getSession's cookies() access takes them out of any static/ISR
  // caching), so nothing there can be serving stale data regardless of
  // this call. This only clears Next's client-side router cache for the
  // Settings page itself, so a soft-navigation back to /settings shows
  // the just-saved values immediately rather than a stale prefetch.
  revalidatePath("/settings");

  redirect("/settings?success=1");
}
