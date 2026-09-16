-- AlterTable
ALTER TABLE "purchase_order_entries" ADD COLUMN IF NOT EXISTS "atc_code" VARCHAR(50);
ALTER TABLE "purchase_order_entries" ADD COLUMN IF NOT EXISTS "ewt" VARCHAR(50);
