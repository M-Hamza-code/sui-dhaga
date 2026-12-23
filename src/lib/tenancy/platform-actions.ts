"use server";

// Server Actions for the Stitch Hub console.
//
// Every one of these crosses tenant boundaries by design, so every one
// starts with requirePlatformAdmin(). None of them touches a shop's
// customers, orders or measurements: the console provisions and
// suspends businesses, it does not reach into their books. That line is
// deliberate — an operator console that can quietly edit a tailor's
// orders is a liability, not a feature.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/tenancy/platform-auth";
import { seedDesignOptionsForShop } from "@/lib/tenancy/shop-provisioning";

export type CreateShopResult = { ok: false; error: string };

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_PREFIX_PATTERN = /^[A-Z]{2,5}$/;

/**
 * Provisions a complete, usable shop: the tenant row, its first admin,
 * and its own copy of the design-option catalogue.
 *
 * All three in one transaction. A shop whose admin failed to be created
 * is unreachable, and a shop with no design options has an order form
 * with empty style pickers — neither is a state worth leaving behind,
 * so none of it is committed unless all of it is.
 *
 * Returns an error object rather than throwing: this is called from a
 * form, and the operator needs the reason on screen.
 */
export async function createShop(formData: FormData): Promise<CreateShopResult | never> {
  await requirePlatformAdmin();

  const name = String(formData.get("name") ?? "").trim();
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase();
  const codePrefix = String(formData.get("codePrefix") ?? "").trim().toUpperCase();
  const adminName = String(formData.get("adminName") ?? "").trim();
  const adminEmail = String(formData.get("adminEmail") ?? "").trim().toLowerCase();
  const adminPassword = String(formData.get("adminPassword") ?? "");

  if (!name) return { ok: false, error: "Shop name is required." };
  if (!SLUG_PATTERN.test(slug)) {
    return { ok: false, error: "URL key must be lowercase letters, numbers and single hyphens — for example sui-dhaga." };
  }
  if (!CODE_PREFIX_PATTERN.test(codePrefix)) {
    return { ok: false, error: "Code prefix must be 2–5 capital letters — for example SD." };
  }
  if (!adminName) return { ok: false, error: "The first admin needs a name." };
  if (!adminEmail.includes("@")) return { ok: false, error: "Enter a valid email address for the first admin." };
  // Matches the shop app's own minimum; a weaker rule here would be a
  // back door into a tenant.
  if (adminPassword.length < 8) return { ok: false, error: "The admin password must be at least 8 characters." };

  const passwordHash = await bcrypt.hash(adminPassword, 12);
  let shopId: string;

  try {
    const shop = await prisma.$transaction(async (tx) => {
      const created = await tx.shop.create({ data: { name, slug, codePrefix } });
      await tx.user.create({
        data: { name: adminName, email: adminEmail, passwordHash, role: "ADMIN", shopId: created.id },
      });
      await seedDesignOptionsForShop(tx, created.id);
      return created;
    });
    shopId = shop.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      // The unique index tells us which collided; email is global,
      // slug is global, and nothing else here is unique.
      const target = String(err.meta?.target ?? "");
      if (target.includes("email")) return { ok: false, error: "That email address is already in use by another account." };
      return { ok: false, error: "That URL key is already taken by another shop." };
    }
    throw err;
  }

  revalidatePath("/platform");
  redirect(`/platform/shops/${shopId}`);
}

/**
 * Suspends or restores a shop.
 *
 * Suspension blocks sign-in and nothing else: the data is untouched and
 * the shop is restored by flipping the same switch back. A tenant is
 * never deleted to disable it — that would take a real business's books
 * with it.
 */
export async function setShopActive(shopId: string, isActive: boolean): Promise<void> {
  await requirePlatformAdmin();
  await prisma.shop.update({ where: { id: shopId }, data: { isActive } });
  revalidatePath("/platform");
  revalidatePath(`/platform/shops/${shopId}`);
}
