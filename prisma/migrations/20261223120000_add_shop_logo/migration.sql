-- Shop logo, stored in the row.
--
-- Purely additive and nullable: every existing shop keeps working with
-- no logo, which is exactly the state they are all in today. See the
-- comment on ShopSettings.logo in schema.prisma for why the bytes live
-- here rather than on disk or in object storage.
ALTER TABLE "shop_settings" ADD COLUMN IF NOT EXISTS "logo" BYTEA;
ALTER TABLE "shop_settings" ADD COLUMN IF NOT EXISTS "logoType" TEXT;
