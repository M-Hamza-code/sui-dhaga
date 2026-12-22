-- Multi-tenancy: one database, one shop_id on every tenant-owned row.
--
-- This migration is deliberately NON-DESTRUCTIVE. Every existing row
-- belongs to the one shop that exists today, so a single `shops` row is
-- created from the current shop_settings and every table is backfilled
-- to it before its shop_id is made NOT NULL. Nothing is dropped that
-- holds data; the only drops are constraints that must widen to include
-- shop_id.
--
-- Row-Level Security is NOT enabled here. It lands in its own migration
-- once application queries are scoped — switching both on at once would
-- mean debugging a silent empty-result failure against unscoped code.

-- ('PLATFORM_ADMIN' was added to the UserRole enum by the migration
-- immediately before this one — Postgres forbids using a new enum value
-- in the transaction that creates it, and the CHECK constraint below
-- uses it.)

-- ── 1. The tenant root ──────────────────────────────────────────────────
CREATE TABLE "shops" (
    "id"         TEXT NOT NULL,
    "slug"       TEXT NOT NULL,
    "codePrefix" TEXT NOT NULL,
    "name"       TEXT NOT NULL,
    "isActive"   BOOLEAN NOT NULL DEFAULT true,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"  TIMESTAMP(3) NOT NULL,
    CONSTRAINT "shops_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "shops_slug_key" ON "shops"("slug");

-- The one existing tenant. Named from the live shop_settings row when
-- there is one, so the shop keeps its own name rather than a placeholder.
INSERT INTO "shops" ("id", "slug", "codePrefix", "name", "isActive", "createdAt", "updatedAt")
SELECT
    'shop_default_0000000000000',
    'sui-dhaga',
    'SD',
    COALESCE((SELECT "name" FROM "shop_settings" LIMIT 1), 'Sui Dhaga'),
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP;

-- ── 2. shop_id on every tenant table ────────────────────────────────────
-- Added nullable, backfilled, then constrained. Doing it in one step
-- would fail on any table that already has rows.
ALTER TABLE "customers"               ADD COLUMN "shopId" TEXT;
ALTER TABLE "measurements"            ADD COLUMN "shopId" TEXT;
ALTER TABLE "coat_measurements"       ADD COLUMN "shopId" TEXT;
ALTER TABLE "orders"                  ADD COLUMN "shopId" TEXT;
ALTER TABLE "order_items"             ADD COLUMN "shopId" TEXT;
ALTER TABLE "measurement_snapshots"   ADD COLUMN "shopId" TEXT;
ALTER TABLE "design_options"          ADD COLUMN "shopId" TEXT;
ALTER TABLE "restore_attempts"        ADD COLUMN "shopId" TEXT;
ALTER TABLE "sync_operation_receipts" ADD COLUMN "shopId" TEXT;
ALTER TABLE "shop_settings"           ADD COLUMN "shopId" TEXT;
-- users.shopId stays nullable forever: null means PLATFORM_ADMIN.
ALTER TABLE "users"                   ADD COLUMN "shopId" TEXT;

UPDATE "customers"               SET "shopId" = 'shop_default_0000000000000';
UPDATE "measurements"            SET "shopId" = 'shop_default_0000000000000';
UPDATE "coat_measurements"       SET "shopId" = 'shop_default_0000000000000';
UPDATE "orders"                  SET "shopId" = 'shop_default_0000000000000';
UPDATE "order_items"             SET "shopId" = 'shop_default_0000000000000';
UPDATE "measurement_snapshots"   SET "shopId" = 'shop_default_0000000000000';
UPDATE "design_options"          SET "shopId" = 'shop_default_0000000000000';
UPDATE "restore_attempts"        SET "shopId" = 'shop_default_0000000000000';
UPDATE "sync_operation_receipts" SET "shopId" = 'shop_default_0000000000000';
UPDATE "shop_settings"           SET "shopId" = 'shop_default_0000000000000';
-- Every user that exists today is the one shop's admin; none is a
-- platform admin, which is only ever created deliberately.
UPDATE "users"                   SET "shopId" = 'shop_default_0000000000000';

ALTER TABLE "customers"               ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "measurements"            ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "coat_measurements"       ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "orders"                  ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "order_items"             ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "measurement_snapshots"   ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "design_options"          ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "restore_attempts"        ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "sync_operation_receipts" ALTER COLUMN "shopId" SET NOT NULL;
ALTER TABLE "shop_settings"           ALTER COLUMN "shopId" SET NOT NULL;

-- ── 3. Foreign keys ─────────────────────────────────────────────────────
ALTER TABLE "customers"               ADD CONSTRAINT "customers_shopId_fkey"               FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "measurements"            ADD CONSTRAINT "measurements_shopId_fkey"            FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coat_measurements"       ADD CONSTRAINT "coat_measurements_shopId_fkey"       FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders"                  ADD CONSTRAINT "orders_shopId_fkey"                  FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "order_items"             ADD CONSTRAINT "order_items_shopId_fkey"             FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "measurement_snapshots"   ADD CONSTRAINT "measurement_snapshots_shopId_fkey"   FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "design_options"          ADD CONSTRAINT "design_options_shopId_fkey"          FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restore_attempts"        ADD CONSTRAINT "restore_attempts_shopId_fkey"        FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "sync_operation_receipts" ADD CONSTRAINT "sync_operation_receipts_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "shop_settings"           ADD CONSTRAINT "shop_settings_shopId_fkey"           FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "users"                   ADD CONSTRAINT "users_shopId_fkey"                   FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A non-platform user must belong to a shop. Prisma cannot express this,
-- so it lives here — without it a STAFF row with a null shopId would be
-- silently unscopeable.
ALTER TABLE "users" ADD CONSTRAINT "users_shop_required_unless_platform"
    CHECK (("role" = 'PLATFORM_ADMIN' AND "shopId" IS NULL)
        OR ("role" <> 'PLATFORM_ADMIN' AND "shopId" IS NOT NULL));

-- ── 4. Widen the uniques that were global ───────────────────────────────
-- customerCode and orderNumber were unique across the whole table. Per
-- shop from here: two shops both numbering from 0001 is correct, and a
-- shared sequence would leak one shop's volume to the other.
DROP INDEX "customers_customerCode_key";
CREATE UNIQUE INDEX "customers_shopId_customerCode_key" ON "customers"("shopId", "customerCode");

DROP INDEX "orders_orderNumber_key";
CREATE UNIQUE INDEX "orders_shopId_orderNumber_key" ON "orders"("shopId", "orderNumber");

DROP INDEX "design_options_category_code_key";
CREATE UNIQUE INDEX "design_options_shopId_category_code_key" ON "design_options"("shopId", "category", "code");

-- shop_settings stops being a hand-enforced singleton and becomes 1:1
-- with Shop. The `singleton` column exists only to make Postgres reject
-- a second row, which is exactly the behaviour being replaced.
DROP INDEX "shop_settings_singleton_key";
ALTER TABLE "shop_settings" DROP COLUMN "singleton";
CREATE UNIQUE INDEX "shop_settings_shopId_key" ON "shop_settings"("shopId");

-- ── 5. Hot-path indexes lead with shopId ────────────────────────────────
-- Every tenant query filters on shopId first, so a trailing shopId would
-- not be used. The old single-column forms are replaced, not kept.
DROP INDEX "customers_phonePrimary_idx";
DROP INDEX "customers_name_idx";
DROP INDEX "customers_deletedAt_idx";
CREATE INDEX "customers_shopId_phonePrimary_idx" ON "customers"("shopId", "phonePrimary");
CREATE INDEX "customers_shopId_name_idx"         ON "customers"("shopId", "name");
CREATE INDEX "customers_shopId_deletedAt_idx"    ON "customers"("shopId", "deletedAt");

DROP INDEX "orders_customerId_idx";
DROP INDEX "orders_status_deliveryDate_idx";
CREATE INDEX "orders_shopId_customerId_idx"            ON "orders"("shopId", "customerId");
CREATE INDEX "orders_shopId_status_deliveryDate_idx"   ON "orders"("shopId", "status", "deliveryDate");

DROP INDEX "design_options_category_isActive_idx";
CREATE INDEX "design_options_shopId_category_isActive_idx" ON "design_options"("shopId", "category", "isActive");

CREATE INDEX "users_shopId_idx"                   ON "users"("shopId");
CREATE INDEX "measurements_shopId_idx"            ON "measurements"("shopId");
CREATE INDEX "coat_measurements_shopId_idx"       ON "coat_measurements"("shopId");
CREATE INDEX "order_items_shopId_idx"             ON "order_items"("shopId");
CREATE INDEX "measurement_snapshots_shopId_idx"   ON "measurement_snapshots"("shopId");
CREATE INDEX "restore_attempts_shopId_idx"        ON "restore_attempts"("shopId");
CREATE INDEX "sync_operation_receipts_shopId_idx" ON "sync_operation_receipts"("shopId");
