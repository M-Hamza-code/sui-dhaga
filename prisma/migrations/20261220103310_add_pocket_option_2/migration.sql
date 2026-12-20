-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "pocketOptionId2" TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "pocketOptionId2" TEXT;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_pocketOptionId2_fkey" FOREIGN KEY ("pocketOptionId2") REFERENCES "design_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_pocketOptionId2_fkey" FOREIGN KEY ("pocketOptionId2") REFERENCES "design_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;
