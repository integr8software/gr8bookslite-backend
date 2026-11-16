ALTER TABLE "sales_quotations" ADD COLUMN "approved_at" TIMESTAMP(3);
ALTER TABLE "sales_orders" ADD COLUMN "approved_at" TIMESTAMP(3);
ALTER TABLE "delivery_receipts" ADD COLUMN "posted_at" TIMESTAMP(3);
ALTER TABLE "sales_invoices" ADD COLUMN "approved_at" TIMESTAMP(3);

-- Older records did not store the exact approval time. Preserve a stable order
-- for them using their last status update, with ID as the tie breaker.
UPDATE "sales_quotations" SET "approved_at" = "updated_at" WHERE "status" = 'Approved';
UPDATE "sales_orders" SET "approved_at" = "updated_at" WHERE "status" = 'Approved';
UPDATE "delivery_receipts" SET "posted_at" = "updated_at" WHERE "status" = 'Posted';
UPDATE "sales_invoices" SET "approved_at" = "updated_at" WHERE "status" IN ('Approved', 'Posted', 'Closed');
