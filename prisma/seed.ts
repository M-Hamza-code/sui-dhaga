import { PrismaClient, DesignOptionCategory, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/**
 * Sui Dhaga — Phase 1 seed script.
 *
 * Seeds exactly two things, per the approved architecture:
 *   1. The single admin account (Phase 1 has no multi-user auth).
 *   2. DesignOption rows for Pocket and Patti/Placket.
 *
 * Step 57 — the real names are now confirmed (matched against the shop's
 * own design photos — see order-options.ts) and replace the old
 * placeholders below. Pocket grew from 3 to 5 options (Pocket D, Side
 * Pocket) and Patti from 2 placeholders to its 3 real options (Chourous,
 * Nok Daar, Fold) — both are still a pure data change, no schema
 * migration, exactly as this file always anticipated. `update` now
 * actually applies label/sortOrder on a re-seed (previously `update: {}`
 * deliberately never touched an existing row, back when the placeholder
 * text was intentionally left alone until someone confirmed the real
 * names) — safe now that these ARE the real, confirmed names.
 */

async function main() {
  // ── 0. The shop this seed belongs to ──────────────────────────────────
  // Multi-tenancy: the admin account and every design option now belong
  // to a shop. SEED_SHOP_SLUG lets a second shop be provisioned with the
  // same script; omitted, it targets the original shop the multi-tenancy
  // migration created, so an existing install re-seeds exactly as before.
  const shopSlug = process.env.SEED_SHOP_SLUG || "sui-dhaga";
  const shop = await prisma.shop.upsert({
    where: { slug: shopSlug },
    update: {},
    create: {
      slug: shopSlug,
      codePrefix: process.env.SEED_SHOP_CODE_PREFIX || "SD",
      name: process.env.SEED_SHOP_NAME || "Sui Dhaga",
    },
  });
  console.log(`✔ Shop ready: ${shop.name} (${shop.slug})`);

  // ── 1. Single admin account ───────────────────────────────────────────
  const adminEmail = process.env.SEED_ADMIN_EMAIL;
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    throw new Error(
      "SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set in .env before seeding. " +
        "See .env.example."
    );
  }

  const passwordHash = await bcrypt.hash(adminPassword, 12);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {}, // do not overwrite an existing admin's password on re-seed
    create: {
      name: "Sui Dhaga Admin",
      email: adminEmail,
      passwordHash,
      shopId: shop.id,
    },
  });

  console.log(`✔ Admin account ready: ${admin.email} (shop: ${shop.slug})`);

  // ── 1b. Platform admin (optional) ─────────────────────────────────────
  // Multi-tenancy — operates the platform across every shop and belongs
  // to none, which is exactly what `shopId: null` means (the
  // users_shop_required_unless_platform CHECK constraint enforces that
  // pairing both ways).
  //
  // Only created when SEED_PLATFORM_ADMIN_EMAIL/PASSWORD are set, so an
  // ordinary shop install never silently gains a cross-shop account.
  // Like the shop admin above, a re-seed never overwrites an existing
  // password.
  const platformEmail = process.env.SEED_PLATFORM_ADMIN_EMAIL;
  const platformPassword = process.env.SEED_PLATFORM_ADMIN_PASSWORD;

  if (platformEmail && platformPassword) {
    const platformAdmin = await prisma.user.upsert({
      where: { email: platformEmail },
      update: {},
      create: {
        name: "Platform Admin",
        email: platformEmail,
        passwordHash: await bcrypt.hash(platformPassword, 12),
        role: UserRole.PLATFORM_ADMIN,
        shopId: null,
      },
    });
    console.log(`✔ Platform admin ready: ${platformAdmin.email} (no shop — cross-shop access)`);
  } else {
    console.log("· Platform admin skipped (SEED_PLATFORM_ADMIN_EMAIL / SEED_PLATFORM_ADMIN_PASSWORD not set)");
  }

  // ── 2. DesignOption rows (Pocket / Patti) ──────────────────────────────
  // Codes are the stable key (order-options.ts's DESIGN_OPTION_IMAGES maps
  // each one to its design photo) — never rename an existing code, only
  // add new ones, so a historical order's pocketOption/pattiOption FK
  // never dangles.
  const pocketOptions = [
    { code: "POCKET_A", label: "Pocket A", sortOrder: 1 },
    { code: "POCKET_B", label: "Pocket B", sortOrder: 2 },
    { code: "POCKET_C", label: "Pocket C", sortOrder: 3 },
    { code: "POCKET_D", label: "Pocket D", sortOrder: 4 },
    { code: "POCKET_E", label: "Side Pocket", sortOrder: 5 },
  ];

  const pattiOptions = [
    { code: "PATTI_A", label: "Chourous Patti", sortOrder: 1 },
    { code: "PATTI_B", label: "Nok Daar Patti", sortOrder: 2 },
    { code: "PATTI_C", label: "Fold Patti", sortOrder: 3 },
  ];

  // Pancha Style — a STYLE choice for the shalwar cuff, distinct from the
  // pre-existing numeric Measurement.pancha/MeasurementSnapshot.pancha
  // (cuff width). No photos yet (real images to be provided later) — see
  // order-options.ts's DESIGN_OPTION_IMAGES, which deliberately has no
  // PANCHA_* entries yet; StyleTile/WorkOrderStyleBox already render a
  // tile with just its label when imageSrc is undefined.
  const panchaOptions = [
    { code: "PANCHA_A", label: "Sada Pancha", sortOrder: 1 },
    { code: "PANCHA_B", label: "Jaali Pancha", sortOrder: 2 },
    { code: "PANCHA_C", label: "Kanta Pancha", sortOrder: 3 },
    { code: "PANCHA_D", label: "Doora Pancha", sortOrder: 4 },
  ];

  for (const option of pocketOptions) {
    await prisma.designOption.upsert({
      where: {
        shopId_category_code: {
          shopId: shop.id,
          category: DesignOptionCategory.POCKET,
          code: option.code,
        },
      },
      update: { label: option.label, sortOrder: option.sortOrder },
      create: {
        shopId: shop.id,
        category: DesignOptionCategory.POCKET,
        ...option,
      },
    });
  }

  for (const option of pattiOptions) {
    await prisma.designOption.upsert({
      where: {
        shopId_category_code: {
          shopId: shop.id,
          category: DesignOptionCategory.PATTI,
          code: option.code,
        },
      },
      update: { label: option.label, sortOrder: option.sortOrder },
      create: {
        shopId: shop.id,
        category: DesignOptionCategory.PATTI,
        ...option,
      },
    });
  }

  for (const option of panchaOptions) {
    await prisma.designOption.upsert({
      where: {
        shopId_category_code: {
          shopId: shop.id,
          category: DesignOptionCategory.PANCHA,
          code: option.code,
        },
      },
      update: { label: option.label, sortOrder: option.sortOrder },
      create: {
        shopId: shop.id,
        category: DesignOptionCategory.PANCHA,
        ...option,
      },
    });
  }

  console.log(
    `✔ Seeded ${pocketOptions.length} Pocket options, ${pattiOptions.length} Patti Style options, and ${panchaOptions.length} Pancha Style options.`
  );
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
