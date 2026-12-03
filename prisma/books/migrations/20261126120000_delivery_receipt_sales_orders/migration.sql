-- A Delivery Receipt can deliver many Sales Orders of one customer (only the newest SO on the DR may stay partial).
CREATE TABLE "delivery_receipt_sales_orders" (
    "delivery_receipt_id" BIGINT NOT NULL,
    "sales_order_id" BIGINT NOT NULL,
    CONSTRAINT "delivery_receipt_sales_orders_pkey" PRIMARY KEY ("delivery_receipt_id", "sales_order_id")
);

CREATE INDEX "delivery_receipt_sales_orders_sales_order_id_idx" ON "delivery_receipt_sales_orders"("sales_order_id");

ALTER TABLE "delivery_receipt_sales_orders" ADD CONSTRAINT "delivery_receipt_sales_orders_delivery_receipt_id_fkey"
  FOREIGN KEY ("delivery_receipt_id") REFERENCES "delivery_receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "delivery_receipt_sales_orders" ADD CONSTRAINT "delivery_receipt_sales_orders_sales_order_id_fkey"
  FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: every existing DR covers exactly its header Sales Order.
INSERT INTO "delivery_receipt_sales_orders" ("delivery_receipt_id", "sales_order_id")
SELECT "id", "sales_order_id" FROM "delivery_receipts" WHERE "sales_order_id" IS NOT NULL
ON CONFLICT DO NOTHING;

-- soNo snapshot now lists every SO on the DR ("SO-1, SO-2").
ALTER TABLE "delivery_receipts" ALTER COLUMN "sales_order_no_snapshot" TYPE VARCHAR(500);
