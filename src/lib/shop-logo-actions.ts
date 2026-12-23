"use server";

// Upload and removal of a shop's logo.
//
// Deliberately NOT folded into updateShopSettings. That action is
// mirrored through the offline sync queue, and an image has no business
// in a FIFO queue of small JSON operations — one 200KB logo would sit
// in front of every pending order on a bad connection. Uploading a logo
// is a rare, deliberate, online-only act, so it is its own action with
// its own round trip.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/auth";
import { requireShopId } from "@/lib/tenancy/shop-context";

/**
 * Raster formats only.
 *
 * SVG is excluded on purpose, and not for want of support: an SVG is a
 * document that can carry script, and this file is served back from our
 * own origin. A shop uploading one would be uploading executable
 * content to a URL on the same domain as its sign-in page. A logo on a
 * receipt and a 48px mark in a header gain nothing from being vector.
 */
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

/**
 * Server-side ceiling. The uploader already downscales to 512px before
 * sending, which lands well under this — so anything near the limit
 * arrived from something other than our own form, which is exactly when
 * a limit needs to exist.
 */
const MAX_BYTES = 512 * 1024;

export type LogoResult = { ok: true } | { ok: false; error: string };

/**
 * Narrow a FormData entry to something with bytes.
 *
 * Deliberately NOT `instanceof File`. `File` only became a Node global
 * in Node 20, and this runs on whatever Node the shop's server has —
 * the development machine is on 18, where `instanceof File` does not
 * merely return false, it throws ReferenceError before any of the
 * validation below can run. `Blob` has been global since Node 18, and
 * every File is a Blob, but the structural check is what actually
 * matters here: a value with a size, a type and arrayBuffer() is one
 * this function can read, whichever runtime produced it.
 */
function asUpload(value: FormDataEntryValue | null): { size: number; type: string; arrayBuffer(): Promise<ArrayBuffer> } | null {
  if (typeof value !== "object" || value === null) return null;
  const candidate = value as { size?: unknown; type?: unknown; arrayBuffer?: unknown };
  if (typeof candidate.size !== "number") return null;
  if (typeof candidate.type !== "string") return null;
  if (typeof candidate.arrayBuffer !== "function") return null;
  return value as { size: number; type: string; arrayBuffer(): Promise<ArrayBuffer> };
}

export async function uploadShopLogo(formData: FormData): Promise<LogoResult> {
  await requireSession();
  const shopId = await requireShopId();

  const file = asUpload(formData.get("logo"));
  if (!file || file.size === 0) {
    return { ok: false, error: "Choose an image file first." };
  }
  if (!ALLOWED_TYPES.has(file.type)) {
    return { ok: false, error: "Use a PNG, JPG or WebP image." };
  }
  if (file.size > MAX_BYTES) {
    return { ok: false, error: "That image is too large. Keep it under 512 KB." };
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  // update, not upsert: a shop cannot have a logo before it has a name
  // and a phone number, and ShopSettings is created by that form. A
  // shop that has never saved its settings is told to do that first
  // rather than having a half-filled row invented underneath it.
  const existing = await prisma.shopSettings.findUnique({ where: { shopId }, select: { id: true } });
  if (!existing) {
    return { ok: false, error: "Save your shop name and phone number first, then add a logo." };
  }

  await prisma.shopSettings.update({
    where: { shopId },
    data: { logo: bytes, logoType: file.type },
  });

  revalidatePath("/settings");
  revalidatePath("/overview");
  return { ok: true };
}

export async function removeShopLogo(): Promise<LogoResult> {
  await requireSession();
  const shopId = await requireShopId();

  // Both columns together, always: `logoType` set with no bytes would
  // make the serving route's "has a logo" check disagree with itself.
  await prisma.shopSettings.updateMany({
    where: { shopId },
    data: { logo: null, logoType: null },
  });

  revalidatePath("/settings");
  revalidatePath("/overview");
  return { ok: true };
}
