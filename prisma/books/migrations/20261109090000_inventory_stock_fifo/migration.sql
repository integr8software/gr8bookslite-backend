CREATE TABLE "inventory_stock_batches" (
  "id" BIGSERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "source_record_id" VARCHAR(100) NOT NULL,
  "source_line_id" VARCHAR(100) NOT NULL,
  "item_code" VARCHAR(80) NOT NULL,
  "warehouse" VARCHAR(180) NOT NULL,
  "received_at" DATE NOT NULL,
  "quantity_received" DECIMAL(18,4) NOT NULL,
  "quantity_remaining" DECIMAL(18,4) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_stock_batches_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "inventory_stock_batches_source_line_key" ON "inventory_stock_batches"("company_id", "source_record_id", "source_line_id");
CREATE INDEX "inventory_stock_batches_fifo_idx" ON "inventory_stock_batches"("company_id", "item_code", "warehouse", "received_at", "id");

CREATE TABLE "inventory_stock_allocations" (
  "id" BIGSERIAL NOT NULL,
  "company_id" INTEGER NOT NULL,
  "delivery_receipt_id" BIGINT NOT NULL,
  "delivery_line_id" VARCHAR(100) NOT NULL,
  "stock_batch_id" BIGINT NOT NULL,
  "quantity" DECIMAL(18,4) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_stock_allocations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "inventory_stock_allocations_receipt_line_batch_key" ON "inventory_stock_allocations"("delivery_receipt_id", "delivery_line_id", "stock_batch_id");
CREATE INDEX "inventory_stock_allocations_receipt_idx" ON "inventory_stock_allocations"("company_id", "delivery_receipt_id");
ALTER TABLE "inventory_stock_allocations" ADD CONSTRAINT "inventory_stock_allocations_stock_batch_id_fkey" FOREIGN KEY ("stock_batch_id") REFERENCES "inventory_stock_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
